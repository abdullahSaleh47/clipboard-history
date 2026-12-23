# Clipboard Flyout

Windows-style clipboard history (<kbd>Win</kbd>+<kbd>V</kbd>) for GNOME Shell. Press your shortcut, pick something you copied earlier, and it is pasted where you were typing.

![Clipboard history panel](docs/screenshot.png)

## Features

- Keeps the last 25 texts and images
- Click an item, or press <kbd>Enter</kbd>, to paste it
- Pin items to keep them after logging out
- Search by typing
- Follows the light or dark style
- Pasting works with non-Latin keyboard layouts such as Arabic

| Key | Action |
| --- | --- |
| Your shortcut | Open or close the history |
| <kbd>↑</kbd> <kbd>↓</kbd> | Move between items |
| <kbd>Enter</kbd> | Paste the selected item |
| <kbd>Delete</kbd> | Delete the selected item |
| <kbd>Esc</kbd> | Close |

## Requirements

GNOME Shell 50. Tested on Ubuntu 26.04 with Wayland.

## Install

Download the latest release and install it:

```bash
wget -O clipboard-history.zip https://github.com/abdullahSaleh47/clipboard-history/releases/latest/download/clipboard-history.zip
gnome-extensions install --force clipboard-history.zip
```

Log out and back in, then enable it:

```bash
gnome-extensions enable clipboard-history@abdullahSaleh47.github.io
```

### Choose a shortcut

There is no default shortcut. Open the settings and choose one, or press **Use** next to *Use Super+V, as on Windows*:

```bash
gnome-extensions prefs clipboard-history@abdullahSaleh47.github.io
```

### Build from source

```bash
git clone https://github.com/abdullahSaleh47/clipboard-history.git
cd clipboard-history
./build.sh
gnome-extensions install --force clipboard-history@abdullahSaleh47.github.io.shell-extension.zip
```

Then log out and enable it as above.

## Good to know

- **Super+V in GNOME** normally opens the notification list. If you choose it here, use <kbd>Super</kbd>+<kbd>M</kbd> for that. The original shortcut comes back when you pick another one or disable the extension.
- **Privacy:** history is gone when you log out. While the screen is locked or the extension is disabled, it waits in your private runtime folder (`$XDG_RUNTIME_DIR`), which is kept in memory and emptied on logout. Pinned items are saved unencrypted in `~/.local/share/clipboard-history-local/`, readable only by your user. Nothing is sent over the network.
- **Passwords** are skipped only when the password manager marks them with `x-kde-passwordManagerHint`. Not all of them do.
- **Terminals** are recognised by name and get <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>. Terminals inside other apps, such as VS Code, may not paste automatically.

## License

[GPL-2.0-or-later](LICENSE)
