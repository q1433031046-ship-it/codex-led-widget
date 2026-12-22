# Codex 额度桌面助手 v1.3.0-beta.1

多屏磁吸重构预览版 / Multi-monitor docking preview.

## 更新内容
- 为停靠状态独立记录所属显示器及工作区锚点，改善混合 DPI、负坐标、屏幕接缝及显示器变化时的落位。
- 展开与收起采用可取消的动画状态，拖动、缩放和菜单交互期间保持稳定。
- 保留已有额度、统计、账户档案和应用标识。

## 验证范围
30 个 Node 自动回归脚本通过。本版本用于多屏问题预览验证；真实 Windows 双屏、混合 DPI 和热插拔尚未实机验证。安装前请备份本机应用数据。稳定用户可继续使用 v1.2.5。

## English
Reworks monitor ownership, placement, mixed-DPI geometry and cancellable docking motion. Existing quota and account features are retained. All 30 Node regression scripts passed in the candidate environment. Physical Windows multi-monitor behavior has not yet been verified. Back up local app data before trial installation; stable users can stay on v1.2.5.
