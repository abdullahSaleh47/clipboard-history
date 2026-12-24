// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {History} from './history.js';
import {Popup} from './popup.js';

// evdev key codes: physical keys, so pasting also works on the Arabic layout.
const KEY_LEFTCTRL = 29;
const KEY_LEFTSHIFT = 42;
const KEY_V = 47;

// Terminals paste with Ctrl+Shift+V.
const TERMINAL = /ptyxis|terminal|console|kgx|konsole|tilix|terminator|alacritty|kitty|ghostty|wezterm|foot|xterm/i;

export default class ClipboardHistoryExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._takeShortcut();
        this._shortcutId = this._settings.connect('changed::toggle-clipboard-flyout', () => {
            this._returnShortcut();
            this._takeShortcut();
        });
        this._history = new History(this._settings, () => this._popup?.refresh());

        const seat = global.stage.context.get_backend().get_default_seat();
        this._keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);

        // Key names are shared by all extensions, and Ubuntu Dock owns 'shortcut'.
        Main.wm.addKeybinding('toggle-clipboard-flyout', this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.POPUP, () => this._toggle());

        this._showHint();
    }

    disable() {
        Main.wm.removeKeybinding('toggle-clipboard-flyout');
        this._popup?.destroy();
        this._popup = null;
        this._settings.disconnect(this._shortcutId);
        this._shortcutId = 0;
        if (this._pasteId)
            GLib.source_remove(this._pasteId);
        this._pasteId = 0;
        this._history.destroy();
        this._history = null;
        this._keyboard = null;
        this._returnShortcut();
        this._settings = null;
    }

    // There is no default shortcut, so say once where to set it.
    _showHint() {
        if (this._settings.get_boolean('hint-shown') ||
            this._settings.get_strv('toggle-clipboard-flyout').length > 0)
            return;
        this._settings.set_boolean('hint-shown', true);
        Main.notify(this.metadata.name, 'Choose a shortcut in the extension settings to open it.');
    }

    _toggle() {
        if (this._popup) {
            this._popup.close();
            return;
        }
        // Another menu is open.
        if (Main.actionMode !== Shell.ActionMode.NORMAL)
            return;
        this._popup = new Popup(this._history,
            item => this._use(item),
            () => (this._popup = null));
    }

    _use(item) {
        this._history.copy(item);
        if (!this._settings.get_boolean('paste-on-select'))
            return;

        // Let the window get keyboard focus back first.
        if (this._pasteId)
            GLib.source_remove(this._pasteId);
        this._pasteId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            this._pasteId = 0;
            this._paste();
            return GLib.SOURCE_REMOVE;
        });
    }

    _paste() {
        const win = global.display.focus_window;
        if (!win)
            return;
        const keys = TERMINAL.test(`${win.get_wm_class()} ${win.get_gtk_application_id()}`)
            ? [KEY_LEFTCTRL, KEY_LEFTSHIFT, KEY_V]
            : [KEY_LEFTCTRL, KEY_V];
        let time = GLib.get_monotonic_time();
        for (const key of keys)
            this._keyboard.notify_key(time++, key, Clutter.KeyState.PRESSED);
        for (const key of keys.reverse())
            this._keyboard.notify_key(time++, key, Clutter.KeyState.RELEASED);
    }

    // GNOME opens the notification list with both Super+V and Super+M. If the user
    // picks one of them, take it over and give it back on change or disable.
    _takeShortcut() {
        const shell = new Gio.Settings({schema_id: 'org.gnome.shell.keybindings'});
        const ours = this._settings.get_strv('toggle-clipboard-flyout');
        const theirs = shell.get_strv('toggle-message-tray');
        const shared = theirs.filter(a => ours.includes(a));
        if (shared.length === 0)
            return;
        this._settings.set_strv('borrowed-accels', shared);
        shell.set_strv('toggle-message-tray', theirs.filter(a => !shared.includes(a)));
    }

    _returnShortcut() {
        const borrowed = this._settings.get_strv('borrowed-accels');
        if (borrowed.length === 0)
            return;
        const shell = new Gio.Settings({schema_id: 'org.gnome.shell.keybindings'});
        const theirs = shell.get_strv('toggle-message-tray').filter(a => !borrowed.includes(a));
        shell.set_strv('toggle-message-tray', [...borrowed, ...theirs]);
        this._settings.reset('borrowed-accels');
    }
}
