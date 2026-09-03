# V2 教学记录：摄像头与视频流

**日期**：2026-06-14  
**版本**：V2 / 14  
**状态**：已完成  
**代码量**：约 40 行  

---

## 引入故事

信用卡数字识别的第一步不是识别数字，而是先拿到图像。

如果输入来自摄像头，程序不会一次性拿到一整段视频，而是不断拿到一张张图片。视频本质上就是很多帧图像快速连续显示：

```text
打开摄像头 -> 读一帧 -> 显示一帧 -> 检查退出 -> 再读下一帧
```

本版本的目标是搭出最小摄像头视频流，并给后续信用卡识别流程留出图像处理入口。

---

## Step 1：读取一帧

```python
import cv2

cap = cv2.VideoCapture(0)

ret, frame = cap.read()

print(ret)
print(frame.shape)

cap.release()
```

逐行解释：

- `import cv2`：导入 OpenCV。
- `cv2.VideoCapture(0)`：打开第 0 个摄像头。
- `ret, frame = cap.read()`：读取一帧，`ret` 表示是否成功，`frame` 是图像数组。
- `frame.shape`：查看图像的高、宽、通道数。
- `cap.release()`：释放摄像头。

互动检查：

- 如果摄像头没有打开成功，`ret` 通常是 `False`。
- `frame.shape` 中最后的 `3` 表示 3 个颜色通道，但 OpenCV 默认顺序是 `BGR`，不是 `RGB`。

---

## Step 2：显示一帧

```python
import cv2

cap = cv2.VideoCapture(0)

ret, frame = cap.read()

if ret:
    cv2.imshow("camera frame", frame)
    cv2.waitKey(0)

cap.release()
cv2.destroyAllWindows()
```

逐行解释：

- `if ret:`：只有成功读到图像时才显示。
- `cv2.imshow("camera frame", frame)`：显示图像窗口。
- `cv2.waitKey(0)`：等待按键，窗口停住。
- `cv2.destroyAllWindows()`：关闭 OpenCV 创建的窗口。

小实验：

把 `cv2.waitKey(0)` 改成 `cv2.waitKey(2000)`，窗口会停留大约 2 秒。

---

## Step 3：最小视频循环

```python
import cv2

cap = cv2.VideoCapture(0)

while True:
    ret, frame = cap.read()

    if not ret:
        print("无法读取摄像头画面")
        break

    cv2.imshow("video", frame)

    if cv2.waitKey(1) == ord("q"):
        break

cap.release()
cv2.destroyAllWindows()
```

关键理解：

- `while True` 让程序持续读取摄像头画面。
- 每次 `cap.read()` 都读一帧新的图像。
- `cv2.waitKey(1)` 会等待约 1ms、刷新窗口，并读取键盘输入。
- `ord("q")` 把字符 `q` 转成按键编码。
- 按下 `q` 时，`break` 跳出循环。

学习者提问：

> `waitKey(1)` 不是控制播放吗，为什么能和按键相等？

解释：

`cv2.waitKey(1)` 不只是等待，它还返回按键编码。没有按键时通常返回 `-1`；按下 `q` 时返回的编码等于 `ord("q")`。

更清楚的写法：

```python
key = cv2.waitKey(1)

if key == ord("q"):
    break
```

---

## Step 4：释放资源

普通收尾：

```python
cap.release()
cv2.destroyAllWindows()
```

更稳的写法：

```python
import cv2

cap = cv2.VideoCapture(0)

try:
    while True:
        ret, frame = cap.read()

        if not ret:
            print("无法读取摄像头画面")
            break

        cv2.imshow("video", frame)

        key = cv2.waitKey(1)
        if key == ord("q"):
            break
finally:
    cap.release()
    cv2.destroyAllWindows()
```

关键理解：

- `except` 负责处理错误。
- `finally` 负责收尾清理。
- `finally` 不是绝对保险箱；如果进程被强制杀掉、断电或解释器崩溃，它可能来不及执行。
- 只要 Python 还在正常接管流程，`finally` 就会尽量执行清理代码。

---

## Step 5：封装成函数

```python
import cv2


def preview_camera(camera_id=0):
    cap = cv2.VideoCapture(camera_id)

    if not cap.isOpened():
        print("无法打开摄像头")
        return

    try:
        while True:
            ret, frame = cap.read()

            if not ret:
                print("无法读取摄像头画面")
                break

            cv2.imshow("video", frame)

            key = cv2.waitKey(1)
            if key == ord("q"):
                break
    finally:
        cap.release()
        cv2.destroyAllWindows()


preview_camera()
```

关键理解：

- `camera_id=0` 是默认参数。
- `preview_camera()` 使用默认摄像头。
- `preview_camera(1)` 会尝试打开第 1 个摄像头，通常是第二个摄像头。
- `cap.isOpened()` 检查设备有没有打开。
- `ret` 检查这一帧有没有读成功。

---

## Step 6：插入灰度处理

```python
ret, frame = cap.read()

if not ret:
    print("无法读取摄像头画面")
    break

gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)

cv2.imshow("gray video", gray)
```

逐行解释：

- `frame` 是 OpenCV 读到的 BGR 彩色图。
- `cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)` 把彩色图转成灰度图。
- 彩色图的形状通常是 `(480, 640, 3)`。
- 灰度图的形状通常是 `(480, 640)`。

学习者误区修正：

灰度图不是两个颜色通道，也不是固定常量。灰度图每个像素只有一个亮度值，通常范围是 `0~255`：

```text
0   = 黑
80  = 深灰
180 = 浅灰
255 = 白
```

---

## Step 7：只打印第一帧 shape

```python
frame_count = 0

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
```

关键理解：

- 视频循环每秒可能执行很多次，直接打印会刷屏。
- `frame_count == 0` 表示只打印第一帧。
- `frame_count < 5` 会打印前 5 帧，对应计数器值 `0~4`。

---

## V2 完整代码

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

## 阶段检查点

- [x] 理解视频是连续很多帧图像
- [x] 理解 `ret` 和 `frame` 的含义
- [x] 理解 OpenCV 默认颜色顺序是 BGR
- [x] 理解 `cv2.imshow()` 用于显示图像
- [x] 理解 `cv2.waitKey()` 同时负责等待、刷新窗口、读取键盘输入
- [x] 理解 `ord("q")` 用于比较按键编码
- [x] 理解 `cap.isOpened()` 和 `ret` 的区别
- [x] 理解 `finally` 的资源释放价值和边界
- [x] 理解灰度图每个像素存的是亮度值
- [x] 理解图像处理步骤应放在 `cap.read()` 成功之后、`imshow()` 之前

---

## 下一版本

V3：图像基础。下一步会从摄像头画面进一步拆解“图像到底是什么数据”，重点理解像素、坐标、通道和 NumPy 数组。
