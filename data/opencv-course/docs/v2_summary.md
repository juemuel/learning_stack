# V2 总结：摄像头与视频流

**日期**：2026-06-14  
**版本**：V2 / 14  
**状态**：已完成  

---

## 核心概念

- **视频流**：视频是连续很多帧图像。
- **读取一帧**：`ret, frame = cap.read()`，`ret` 表示是否成功，`frame` 是图像数据。
- **BGR 通道**：OpenCV 默认彩色顺序是 BGR，不是 RGB。
- **窗口显示**：`cv2.imshow()` 显示图像，`cv2.waitKey()` 等待、刷新窗口并读取键盘输入。
- **按键退出**：`ord("q")` 把字符 `q` 转成按键编码，用于和 `waitKey()` 的返回值比较。
- **资源释放**：`cap.release()` 释放摄像头，`cv2.destroyAllWindows()` 关闭窗口。
- **设备级检查与帧级检查**：`cap.isOpened()` 检查摄像头是否打开，`ret` 检查当前帧是否读取成功。
- **灰度图**：灰度图每个像素只有一个亮度值，通常范围是 `0~255`。

---

## 最终代码

```python
import cv2


def preview_camera(camera_id=0):
    cap = cv2.VideoCapture(camera_id)

    if not cap.isOpened():
        print("无法打开摄像头")
        return

    frame_count = 0

    try:
        while True:
            ret, frame = cap.read()

            if not ret:
                print("无法读取摄像头画面")
                break

            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)

            if frame_count == 0:
                print("color shape:", frame.shape)
                print("gray shape:", gray.shape)

            frame_count += 1

            cv2.imshow("color video", frame)
            cv2.imshow("gray video", gray)

            key = cv2.waitKey(1)
            if key == ord("q"):
                break
    finally:
        cap.release()
        cv2.destroyAllWindows()


preview_camera()
```

---

## OpenCV 函数表

| 函数 | 作用 |
|------|------|
| `cv2.VideoCapture(0)` | 打开第 0 个摄像头 |
| `cap.isOpened()` | 判断摄像头设备是否成功打开 |
| `cap.read()` | 从摄像头读取一帧 |
| `cv2.imshow(name, image)` | 在窗口中显示图像 |
| `cv2.waitKey(ms)` | 等待、刷新窗口并读取按键 |
| `cv2.cvtColor(image, code)` | 转换颜色空间 |
| `cv2.COLOR_BGR2GRAY` | BGR 彩色图转灰度图 |
| `cap.release()` | 释放摄像头 |
| `cv2.destroyAllWindows()` | 关闭 OpenCV 窗口 |

---

## 小实验记录

| 实验 | 结论 |
|------|------|
| `waitKey(0)` | 单帧暂停，直到按键 |
| `waitKey(1)` | 每帧短暂等待，适合实时视频 |
| `waitKey(2000)` | 每帧停约 2 秒，画面像慢速翻页 |
| 退出键从 `q` 改成 `Esc` | 使用 `key == 27` |
| `preview_camera(1)` | 尝试打开第 1 个摄像头，通常是第二个摄像头 |
| 同时显示彩色和灰度窗口 | 可以对比 BGR 图与灰度图 |
| 只打印第一帧 shape | 用 `frame_count == 0` 避免刷屏 |

---

## 常见错误

- 把 OpenCV 的默认彩色格式误认为 RGB。实际是 BGR。
- 忘记判断 `ret`，导致空图像传给 `imshow()`。
- 忘记 `cv2.waitKey()`，窗口可能不刷新或一闪而过。
- 把 `cv2.waitKey(1)` 理解成严格 1ms 一帧。它只是每帧至少等待约 1ms，实际帧率还受摄像头和处理耗时影响。
- 把 `cv2.waitKey()` 返回值当成字符串。它返回的是按键编码数字。
- 误以为灰度图有两个通道。灰度图每个像素只有一个亮度值。
- 忘记 `cap.release()` 和 `cv2.destroyAllWindows()`。

---

## 阶段检查点

- [x] 能解释 `ret`、`frame`、`frame.shape`
- [x] 能写出最小视频循环
- [x] 能解释 `cv2.waitKey(1) == ord("q")`
- [x] 能说明 `cap.isOpened()` 与 `ret` 的区别
- [x] 能把彩色帧转成灰度帧
- [x] 能解释为什么图像处理要放在 `cap.read()` 成功之后、`imshow()` 之前

---

## 版本档案

| 属性 | 值 |
|------|-----|
| 版本号 | V2 |
| 名称 | 摄像头与视频流 |
| 状态 | 已完成 |
| 日期 | 2026-06-14 |
| 下一版本 | V3：图像基础：像素与数据结构 |
