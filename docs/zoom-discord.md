# Use LensLab Studio as a camera in Zoom and Discord

A web page can't add a camera to your computer by itself; that needs a driver. LensLab therefore
does two things:

1. It is **installable as a desktop app** (a Progressive Web App). Once installed it has its own
   window and icon, and it works offline.
2. It has an **Output Window**: a clean window that shows only the Live picture. The free,
   open-source [OBS Studio](https://obsproject.com) captures that window and offers it to other
   apps as **OBS Virtual Camera**. On Windows and macOS this camera is built into OBS (since
   version 26); on Linux it uses the v4l2loopback module. See OBS's
   [Virtual Camera Guide](https://obsproject.com/kb/Virtual-Camera-Guide).

Nothing leaves your computer: LensLab, the Output Window and OBS all run locally.

## 1 · Install LensLab (optional)
- **Chrome or Edge** (Windows, macOS, Linux, ChromeOS): press **Install App** in LensLab's top
  bar, or use the install icon in the address bar. Desktop installation works in Chrome and Edge
  ([web.dev](https://web.dev/learn/pwa/installation)).
- **Safari on macOS 14 (Sonoma) or later:** File → Add to Dock.

## 2 · Set up your look
Go **Live** and choose your filters. For calls:
- **Fast mode** (Lab → Fast mode) gives the smoothest picture.
- **Green screen** (Lab → Background) swaps your background for a blur, a colour, a picture or a
  video. Use **Colour key** with a green or blue backdrop, or **Person cutout** without one.

## 3 · Open the Output Window
Press **Output Window** in Live. Keep it open and don't minimise it while you're in the call.

## 4 · OBS Studio → Virtual Camera
1. Install OBS Studio from obsproject.com.
2. Under Sources, press **+** and add **Window Capture**. On a Mac, add **macOS Screen Capture**
   and set its method to Window. Pick **LensLab Output**.
3. Right-click the source and choose Transform → Fit to screen.
4. Press **Start Virtual Camera**.

The first time on a Mac, approve OBS's camera extension in System Settings and allow OBS to record
the screen ([OBS troubleshooting](https://obsproject.com/kb/virtual-camera-troubleshooting)).

## 5 · Choose the camera
- **Zoom:** Settings → Video → Camera → **OBS Virtual Camera**.
- **Discord:** User Settings → Voice & Video → Camera → **OBS Virtual Camera**.

Pick OBS Virtual Camera, not your webcam: LensLab is already using your webcam, and on Windows only
one app can use a webcam at a time.

## No OBS?
Share the Output Window with screen sharing in Zoom or Discord. Others see it as a shared screen,
not as your camera.
