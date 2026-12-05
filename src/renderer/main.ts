/** 渲染进程入口：组装 Model、View、Controller，并完成首屏渲染。 */
import { PlayerController } from "./controller/playerController";
import { log } from "./log";
import { PlayerModel } from "./model/playerModel";
import { PlayerView } from "./view/playerView";

const view = new PlayerView();
const model = new PlayerModel(view.audio);
new PlayerController(model, view);

// 初始状态：列表为空、播放按钮禁用、进度归零。
view.render(model.snapshot);

window.addEventListener("error", (event) => {
  log("ERROR", "未捕获的界面异常", event.message);
});

window.addEventListener("unhandledrejection", (event) => {
  log("ERROR", "未处理的异步异常", String(event.reason));
});

void window.adoplay.logPath().then((path) => {
  log("INFO", "日志文件", path);
});
