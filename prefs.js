// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {readSnippets, writeSnippets} from './snippets.js';

const OPEN_CLIPBOARD = 'toggle-clipboard-flyout';
const OPEN_SNIPPETS = 'toggle-clipboard-snippets';
const SUPER_V = '<Super>v';

export default class ClipboardPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        window.add(page);

        const shortcuts = new Adw.PreferencesGroup({title: 'Shortcuts'});
        page.add(shortcuts);

        shortcuts.add(this._shortcutRow(window, settings, OPEN_CLIPBOARD,
            'Open the clipboard panel'));

        // GNOME already uses Super+V, so it can't be typed into the dialog.
        const superV = new Adw.ActionRow({
            title: 'Use Super+V, as on Windows',
            subtitle: 'The notification list stays on Super+M',
        });
        const use = new Gtk.Button({label: 'Use', valign: Gtk.Align.CENTER});
        use.connect('clicked', () => this._setShortcut(settings, OPEN_CLIPBOARD, SUPER_V));
        superV.add_suffix(use);
        superV.activatable_widget = use;
        shortcuts.add(superV);
        this._watch(window, settings, OPEN_CLIPBOARD, () => {
            use.sensitive = !settings.get_strv(OPEN_CLIPBOARD).includes(SUPER_V);
        });

        shortcuts.add(this._shortcutRow(window, settings, OPEN_SNIPPETS,
            'Open the snippets', 'Optional: Tab also switches to them in the panel'));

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

        page.add(this._snippetsGroup(window, settings));
    }

    // Runs update now and on every change, until the window closes.
    _watch(window, settings, key, update) {
        const id = settings.connect(`changed::${key}`, update);
        window.connect('close-request', () => {
            settings.disconnect(id);
            return false;
        });
        update();
    }

    _shortcutRow(window, settings, key, title, subtitle = '') {
        const row = new Adw.ActionRow({title, subtitle});
        const label = new Gtk.ShortcutLabel({
            disabled_text: 'Not set',
            valign: Gtk.Align.CENTER,
        });
        const change = new Gtk.Button({label: 'Change…', valign: Gtk.Align.CENTER});
        change.connect('clicked', () => this._capture(window, settings, key));
        row.add_suffix(label);
        row.add_suffix(change);
        row.activatable_widget = change;
        this._watch(window, settings, key, () => {
            label.accelerator = settings.get_strv(key)[0] ?? '';
        });
        return row;
    }

    _setShortcut(settings, key, accel) {
        // One shortcut can't open both tabs: the last choice wins.
        const other = key === OPEN_CLIPBOARD ? OPEN_SNIPPETS : OPEN_CLIPBOARD;
        if (settings.get_strv(other).includes(accel))
            settings.set_strv(other, []);
        settings.set_strv(key, [accel]);
    }

    _snippetsGroup(window, settings) {
        const group = new Adw.PreferencesGroup({
            title: 'Snippets',
            description: 'Texts you use often. Saved unencrypted, so don’t keep passwords here.',
        });
        const add = new Gtk.Button({
            child: new Adw.ButtonContent({icon_name: 'list-add-symbolic', label: 'Add'}),
            valign: Gtk.Align.CENTER,
        });
        add.connect('clicked', () => this._editSnippet(window, null, snippet =>
            writeSnippets(settings, [...readSnippets(settings), snippet])));
        group.header_suffix = add;

        let rows = [];
        this._watch(window, settings, 'snippets', () => {
            rows.forEach(row => group.remove(row));
            rows = readSnippets(settings).map((snippet, i) =>
                this._snippetRow(window, settings, snippet, i));
            rows.forEach(row => group.add(row));
        });
        return group;
    }

    _snippetRow(window, settings, snippet, index) {
        const preview = snippet.text.trim().replace(/\s+/g, ' ').slice(0, 200);
        const row = new Adw.ActionRow({
            use_markup: false,
            title: snippet.name || preview,
            subtitle: snippet.name ? preview : '',
            title_lines: 1,
            subtitle_lines: 1,
            activatable: true,
        });
        row.connect('activated', () => this._editSnippet(window, snippet, changed =>
            writeSnippets(settings, readSnippets(settings).with(index, changed))));

        const remove = new Gtk.Button({
            icon_name: 'user-trash-symbolic',
            tooltip_text: 'Delete',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        remove.connect('clicked', () => {
            writeSnippets(settings, readSnippets(settings).toSpliced(index, 1));
            const toast = new Adw.Toast({title: 'Snippet deleted', button_label: 'Undo'});
            toast.connect('button-clicked', () =>
                writeSnippets(settings, readSnippets(settings).toSpliced(index, 0, snippet)));
            window.add_toast(toast);
        });
        row.add_suffix(remove);
        return row;
    }

    _editSnippet(window, snippet, onSave) {
        const name = new Adw.EntryRow({title: 'Name (optional)', text: snippet?.name ?? ''});
        const names = new Adw.PreferencesGroup();
        names.add(name);

        const view = new Gtk.TextView({
            wrap_mode: Gtk.WrapMode.WORD_CHAR,
            accepts_tab: false,
            top_margin: 12,
            bottom_margin: 12,
            left_margin: 12,
            right_margin: 12,
        });
        view.buffer.text = snippet?.text ?? '';
        view.update_property([Gtk.AccessibleProperty.LABEL], ['Text']);
        const texts = new Adw.PreferencesGroup({title: 'Text', vexpand: true});
        texts.add(new Gtk.ScrolledWindow({
            child: view,
            vexpand: true,
            min_content_height: 180,
            overflow: Gtk.Overflow.HIDDEN,
            css_classes: ['card'],
        }));

        const box = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 18,
            margin_top: 12,
            margin_bottom: 18,
            margin_start: 18,
            margin_end: 18,
        });
        box.append(names);
        box.append(texts);

        const cancel = new Gtk.Button({label: 'Cancel'});
        const save = new Gtk.Button({label: 'Save', css_classes: ['suggested-action']});
        const header = new Adw.HeaderBar({
            show_start_title_buttons: false,
            show_end_title_buttons: false,
        });
        header.pack_start(cancel);
        header.pack_end(save);
        const content = new Adw.ToolbarView({content: box});
        content.add_top_bar(header);

        const dialog = new Adw.Dialog({
            title: snippet ? 'Edit Snippet' : 'New Snippet',
            content_width: 440,
            child: content,
            focus_widget: snippet ? view : name,
        });
        const check = () => (save.sensitive = view.buffer.text.trim() !== '');
        view.buffer.connect('changed', check);
        check();
        cancel.connect('clicked', () => dialog.close());
        save.connect('clicked', () => {
            onSave({name: name.text.trim(), text: view.buffer.text});
            dialog.close();
        });
        dialog.present(window);
    }

    _capture(window, settings, key) {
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
                settings.set_strv(key, []);
                dialog.close();
            } else if ((mask & ~Gdk.ModifierType.SHIFT_MASK) !== 0 &&
                Gtk.accelerator_valid(keyval, mask)) {
                this._setShortcut(settings, key,
                    Gtk.accelerator_name_with_keycode(null, keyval, keycode, mask));
                dialog.close();
            }
            return Gdk.EVENT_STOP;
        });
        dialog.add_controller(keys);
        dialog.present(window);
    }
}
