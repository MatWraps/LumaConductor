# LumaConductor 4.1.1

This update finds xLights when it is installed on another drive or in a custom folder.

- LumaConductor now reads the install folder that xLights records in Windows, and the program Windows uses to open XSQ files. Before, it mostly checked the default folders.
- **Settings → xLights** shows whether xLights was found, with its location and, when available, its version. If it was not found, click **Browse for xLights…** and choose xLights.exe. LumaConductor remembers your choice.
- **Choose show…** is now always available on Windows. Before, it was hidden when neither xLights nor a saved show was found.
- **Send to xLights** checks for xLights again and opens Settings if it is still missing. Messages now say what to do.
- Windows file pickers now open in front of the browser.
- Esc no longer closes a filled preview or timeline while you are typing in a text field.

Rendering directly with xLights still needs Windows. On macOS and Linux, export the XSQ and open it in xLights.
