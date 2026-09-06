const assert = require("node:assert/strict");
const {
  requestAccountData
} = require("../src/main/quota-service");

function fakeSession({ loggedIn = false, loginSucceeds = true } = {}) {
  const calls = [];
  let accountReads = 0;
  let closed = false;
  return {
    calls,
    get closed() { return closed; },
    async start() { calls.push(["start"]); },
    async request(method, params) {
      calls.push([method, params]);
      if (method === "account/read") {
        accountReads += 1;
        return {
          account: loggedIn || accountReads > 1
            ? { type: "chatgpt", email: "owner@example.com", planType: "pro" }
            : null
        };
      }
      if (method === "account/login/start") {
        return { loginId: "login-1", authUrl: "https://auth.openai.com/example" };
      }
      if (method === "account/rateLimits/read") return { rateLimitsByLimitId: { codex: {} } };
      if (method === "account/usage/read") return { dailyUsageBuckets: [] };
      throw new Error(`unexpected method ${method}`);
    },
    async waitForNotification(method, predicate, timeoutMs) {
      calls.push(["wait", method, timeoutMs]);
      const notification = { loginId: "login-1", success: loginSucceeds, error: loginSucceeds ? null : "denied" };
      assert.equal(predicate(notification), true);
      return notification;
    },
    close() { closed = true; calls.push(["close"]); }
  };
}

(async () => {
  const existingLogin = fakeSession({ loggedIn: true });
  const originalRequest = existingLogin.request.bind(existingLogin);
  existingLogin.request = async (method, params) => {
    // Observed CLI behavior: forcing token refresh returns an empty account,
    // while ordinary account reads and authenticated quota requests succeed.
    if (method === "account/read" && params?.refreshToken) return { account: null };
    return originalRequest(method, params);
  };
  const existingResult = await requestAccountData({ createSession: () => existingLogin });
  assert.ok(existingResult.account);
  assert.ok(existingResult.rateLimits);
  assert.equal(existingLogin.closed, true);

  const session = fakeSession();
  const phases = [];
  const urls = [];
  let waiterWasReadyWhenBrowserOpened = false;
  const result = await requestAccountData({
    createSession: () => session,
    ensureAuthenticated: true,
    onPhase: (phase) => phases.push(phase),
    onLoginUrl: (url) => {
      urls.push(url);
      waiterWasReadyWhenBrowserOpened = session.calls.some((call) => call[0] === "wait");
    }
  });
  assert.ok(result.rateLimits);
  assert.match(result.account.profileId, /^acct-[a-f0-9]{24}$/);
  assert.equal(result.account.displayName, "owner@example.com");
  assert.equal(result.account.planType, "pro");
  assert.deepEqual(Object.keys(result.account).sort(), ["accountType", "displayName", "planType", "profileId"]);
  assert.deepEqual(phases, ["checking", "login_required", "waiting_for_login", "refreshing"]);
  assert.deepEqual(urls, ["https://auth.openai.com/example"]);
  assert.equal(waiterWasReadyWhenBrowserOpened, true, "login completion waiter must exist before opening the browser");
  assert.deepEqual(session.calls.map((call) => call[0]), [
    "start",
    "account/read",
    "account/login/start",
    "wait",
    "account/read",
    "account/rateLimits/read",
    "account/usage/read",
    "close"
  ]);
  assert.deepEqual(session.calls[1][1], { refreshToken: false });
  assert.equal(session.closed, true);

  const unauthenticated = fakeSession();
  await assert.rejects(
    requestAccountData({ createSession: () => unauthenticated }),
    (error) => error?.code === "CODEX_AUTH_REQUIRED"
  );
  assert.equal(unauthenticated.closed, true);

  const failedLogin = fakeSession({ loginSucceeds: false });
  await assert.rejects(
    requestAccountData({
      createSession: () => failedLogin,
      ensureAuthenticated: true,
      onLoginUrl: () => {}
    }),
    /denied/
  );
  assert.equal(failedLogin.closed, true);

  let sessionAttempts = 0;
  const recovered = await requestAccountData({
    createSession: () => {
      sessionAttempts += 1;
      if (sessionAttempts === 1) {
        return {
          async start() {},
          async request() { throw new Error("Codex request timed out: account/read"); },
          close() {}
        };
      }
      return fakeSession({ loggedIn: true });
    }
  });
  assert.ok(recovered.rateLimits);
  assert.equal(sessionAttempts, 2, "a cold-start account timeout should retry with a fresh session once");

  console.log("quota-authentication-tests-passed");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
