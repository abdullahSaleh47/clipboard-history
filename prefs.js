// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const SUPER_V = '<Super>v';

export default class ClipboardPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        window.add(page);

        const shortcuts = new Adw.PreferencesGroup({title: 'Shortcut'});
        page.add(shortcuts);

        const row = new Adw.ActionRow({title: 'Open the clipboard panel'});
        const label = new Gtk.ShortcutLabel({
            disabled_text: 'Not set',
            valign: Gtk.Align.CENTER,
        });
        const change = new Gtk.Button({label: 'Change…', valign: Gtk.Align.CENTER});
        change.connect('clicked', () => this._capture(window, settings));
        row.add_suffix(label);
        row.add_suffix(change);
        row.activatable_widget = change;
        shortcuts.add(row);

        // GNOME already uses Super+V, so it can't be typed into the dialog.
        const superV = new Adw.ActionRow({
            title: 'Use Super+V, as on Windows',
            subtitle: 'The notification list stays on Super+M',
        });
        const use = new Gtk.Button({label: 'Use', valign: Gtk.Align.CENTER});
        use.connect('clicked', () => settings.set_strv('toggle-clipboard-flyout', [SUPER_V]));
        superV.add_suffix(use);
        superV.activatable_widget = use;
        shortcuts.add(superV);

        const update = () => {
            const [accel = ''] = settings.get_strv('toggle-clipboard-flyout');
            label.accelerator = accel;
            use.sensitive = accel !== SUPER_V;
        };
        const updateId = settings.connect('changed::toggle-clipboard-flyout', update);
        window.connect('close-request', () => {
            settings.disconnect(updateId);
            return false;
        });
        update();

        const behaviour = new Adw.PreferencesGroup({title: 'Behaviour'});
        page.add(behaviour);

        const paste = new Adw.SwitchRow({
            title: 'Paste when an item is chosen',
            subtitle: 'When off, the item is only copied',
        });
        settings.bind('paste-on-select', paste, 'active', Gio.SettingsBindFlags.DEFAULT);
        behaviour.add(paste);

        const max = Adw.SpinRow.new_with_range(5, 200, 1);
        max.title = 'Items to keep';
        max.subtitle = 'Pinned items are not counted';
        settings.bind('max-items', max, 'value', Gio.SettingsBindFlags.DEFAULT);
        behaviour.add(max);
    }

    _capture(window, settings) {
        const dialog = new Adw.AlertDialog({
            heading: 'Set Shortcut',
            body: 'Press the new shortcut, Backspace to remove it, or Esc to cancel.',
        });
        dialog.add_response('cancel', 'Cancel');

        const keys = new Gtk.EventControllerKey({
            propagation_phase: Gtk.PropagationPhase.CAPTURE,
        });
        keys.connect('key-pressed', (_c, keyval, keycode, state) => {
            const mask = state & Gtk.accelerator_get_default_mod_mask();
            if (mask === 0 && keyval === Gdk.KEY_Escape) {
                dialog.close();
            } else if (mask === 0 && keyval === Gdk.KEY_BackSpace) {
                settings.set_strv('toggle-clipboard-flyout', []);
                dialog.close();
            } else if ((mask & ~Gdk.ModifierType.SHIFT_MASK) !== 0 &&
                Gtk.accelerator_valid(keyval, mask)) {
                settings.set_strv('toggle-clipboard-flyout',
                    [Gtk.accelerator_name_with_keycode(null, keyval, keycode, mask)]);
                dialog.close();
            }
            return Gdk.EVENT_STOP;
        });
        dialog.add_controller(keys);
        dialog.present(window);
    }
}
