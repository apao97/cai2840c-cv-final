# OpenCV-Python API cheat sheet (5.x)

All calls are `cv2.<name>`. Signatures shown with the arguments you normally need.
Verified against docs.opencv.org (4.x/5.x tutorials) and the 5.x migration notes, 2026-12-05.

## Reading, writing, showing
| Task | Call | Notes |
|---|---|---|
| Read image | `cv2.imread(path, cv2.IMREAD_COLOR)` | BGR uint8; `IMREAD_GRAYSCALE`, `IMREAD_UNCHANGED` (keeps alpha). Returns `None` on failure |
| Read from bytes | `cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)` | For uploads / HTTP bodies |
| Write image | `cv2.imwrite(path, img, [cv2.IMWRITE_JPEG_QUALITY, 90])` | Returns bool; extension picks the codec |
| Encode to bytes | `ok, buf = cv2.imencode(".png", img)` | `buf.tobytes()` for HTTP responses |
| Show (desktop only) | `cv2.imshow("win", img); cv2.waitKey(0); cv2.destroyAllWindows()` | Not available in headless wheels |
| Video in | `cv2.VideoCapture(path_or_index)` | `.read()` → `(ok, frame)`; `.get(cv2.CAP_PROP_FPS)`; unsupported props return -1 in 5.x |
| Video out | `cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"mp4v"), fps, (w, h))` | Frame size must match exactly; `isColor=False` for gray |

## Color spaces
`cv2.cvtColor(img, code)` — `COLOR_BGR2GRAY`, `COLOR_BGR2RGB`, `COLOR_BGR2HSV` (H is 0–179 for uint8), `COLOR_BGR2LAB`, `COLOR_BGRA2BGR`, `COLOR_RGBA2GRAY` (browser canvas data).
5.1 adds Oklab conversions.
Color range mask: `cv2.inRange(hsv, np.array([h1,s1,v1]), np.array([h2,s2,v2]))`.

## Geometric transforms
| Task | Call |
|---|---|
| Resize | `cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)` or `cv2.resize(img, None, fx=0.5, fy=0.5)` |
| Flip | `cv2.flip(img, 1)` (1 horizontal, 0 vertical, -1 both) |
| Rotate 90° | `cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE)` |
| Rotate any angle | `M = cv2.getRotationMatrix2D((cx, cy), angle_deg, scale); cv2.warpAffine(img, M, (w, h))` |
| Perspective | `M = cv2.getPerspectiveTransform(src4, dst4)` (float32 4×2) → `cv2.warpPerspective(img, M, (w, h))` |
| Homography | `H, mask = cv2.findHomography(src_pts, dst_pts, cv2.RANSAC, 5.0)` |

5.x note: `INTER_NEAREST` now matches Pillow's nearest-neighbor; bilinear/bicubic warps are slightly more accurate than 4.x (pixel values differ a little).

## Filtering and enhancement
| Task | Call |
|---|---|
| Gaussian blur | `cv2.GaussianBlur(img, (5, 5), 0)` (kernel sizes odd) |
| Median (salt-and-pepper) | `cv2.medianBlur(img, 5)` |
| Edge-preserving smooth | `cv2.bilateralFilter(img, 9, 75, 75)` |
| Custom kernel | `cv2.filter2D(img, -1, kernel)` |
| Sharpen | `cv2.filter2D(img, -1, np.array([[0,-1,0],[-1,5,-1],[0,-1,0]]))` |
| Histogram equalize | `cv2.equalizeHist(gray)`; local: `cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8,8)).apply(gray)` |
| Denoise color | `cv2.fastNlMeansDenoisingColored(img, None, 10, 10, 7, 21)` |
| Inpaint | `cv2.inpaint(img, mask, 3, cv2.INPAINT_TELEA)` |

## Thresholding and edges
| Task | Call |
|---|---|
| Global | `ret, th = cv2.threshold(gray, 127, 255, cv2.THRESH_BINARY)` |
| Otsu | `cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)` |
| Adaptive | `cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 11, 2)` |
| Canny | `cv2.Canny(gray, 50, 150)` |
| Sobel | `cv2.Sobel(gray, cv2.CV_64F, 1, 0, ksize=3)` |
| Laplacian (blur score) | `cv2.Laplacian(gray, cv2.CV_64F).var()` — low variance = blurry |

## Morphology
Kernel: `k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))`
`cv2.erode(m, k)`, `cv2.dilate(m, k)`, `cv2.morphologyEx(m, cv2.MORPH_OPEN | MORPH_CLOSE | MORPH_GRADIENT | MORPH_TOPHAT, k)`.
5.1 accepts `CV_Bool` masks too.

## Contours and shape analysis
```python
contours, hierarchy = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
cv2.drawContours(img, contours, -1, (0, 255, 0), 2)
area = cv2.contourArea(c); perim = cv2.arcLength(c, True)
approx = cv2.approxPolyDP(c, 0.02 * perim, True)          # len(approx)==4 → quadrilateral
x, y, w, h = cv2.boundingRect(c)
(cx, cy), (rw, rh), angle = cv2.minAreaRect(c); box = cv2.boxPoints(((cx, cy), (rw, rh), angle))
(ex, ey), r = cv2.minEnclosingCircle(c)
hull = cv2.convexHull(c)
M = cv2.moments(c); centroid = (M["m10"] / M["m00"], M["m01"] / M["m00"]) if M["m00"] else None
n, labels, stats, centroids = cv2.connectedComponentsWithStats(binary, connectivity=8)
```
`findContours` returns 2 values (since 4.x). Input must be single-channel binary (uint8).

## Template matching and circles/lines
- `res = cv2.matchTemplate(gray, tmpl, cv2.TM_CCOEFF_NORMED); _, maxv, _, maxloc = cv2.minMaxLoc(res)` (5.1: parallelized)
- `cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT, dp=1.2, minDist=20, param1=100, param2=30, minRadius=5, maxRadius=100)`
- `cv2.HoughLinesP(edges, 1, np.pi/180, threshold=50, minLineLength=30, maxLineGap=10)`

## Features and matching (main module in 5.x: SIFT, ORB, FAST, MSER, AKAZE, BRISK)
```python
orb = cv2.ORB_create(nfeatures=1000)
kp1, d1 = orb.detectAndCompute(gray1, None); kp2, d2 = orb.detectAndCompute(gray2, None)
bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
matches = sorted(bf.match(d1, d2), key=lambda m: m.distance)
# SIFT: cv2.SIFT_create(); use NORM_L2 or FLANN; Lowe ratio test with knnMatch(k=2)
src = np.float32([kp1[m.queryIdx].pt for m in matches]).reshape(-1, 1, 2)
dst = np.float32([kp2[m.trainIdx].pt for m in matches]).reshape(-1, 1, 2)
H, inliers = cv2.findHomography(src, dst, cv2.RANSAC, 5.0)
```
SURF/BRIEF/FREAK/DAISY/LUCID → contrib (`cv2.xfeatures2d`).

## Optical flow and background subtraction
- Sparse: `p1, st, err = cv2.calcOpticalFlowPyrLK(prev_gray, gray, p0, None)` with `p0 = cv2.goodFeaturesToTrack(prev_gray, 100, 0.3, 7)`
- Dense: `cv2.calcOpticalFlowFarneback(prev_gray, gray, None, 0.5, 3, 15, 3, 5, 1.2, 0)`
- Motion mask: `bg = cv2.createBackgroundSubtractorMOG2(); fg = bg.apply(frame)`

## Drawing
`cv2.line`, `cv2.rectangle`, `cv2.circle`, `cv2.ellipse`, `cv2.polylines(img, [pts], True, color, 2)`, `cv2.fillPoly`.
Text, legacy: `cv2.putText(img, "Hi", (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255,255,255), 2)` (renders with Rubik in 5.x).
Text, 5.x UTF-8 API: `font = cv2.FontFace("sans"); cv2.putText(img, "Hola ¿qué tal?", (10, 50), (255,255,255), font, 32)`.
Colors are BGR tuples. Coordinates must be Python ints.

## Camera calibration (calib module in 5.x; Python names unchanged)
`ret, corners = cv2.findChessboardCorners(gray, (9, 6))` → `cv2.cornerSubPix(...)` → `cv2.calibrateCamera(objpts, imgpts, gray.shape[::-1], None, None)` → `cv2.undistort(img, K, dist)`.
Pose: `cv2.solvePnP(objpts, imgpts, K, dist)`.

## QR / barcodes (objdetect)
`data, pts, _ = cv2.QRCodeDetector().detectAndDecode(img)`; barcodes: `cv2.barcode.BarcodeDetector().detectAndDecode(img)`.

## NumPy interop
- OpenCV images are plain `np.ndarray`. `img.shape → (h, w, c)`, `img.dtype → uint8`.
- To float for math: `img.astype(np.float32) / 255.0`; back: `np.clip(x * 255, 0, 255).astype(np.uint8)`.
- Contiguity: functions need C-contiguous arrays; after fancy slicing/transpose use `np.ascontiguousarray(a)`.
