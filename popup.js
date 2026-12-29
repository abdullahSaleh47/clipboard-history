// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {searchSnippets} from './snippets.js';
import {thumbnail} from './thumbnail.js';

const WIDTH = 360;
const HEIGHT = 460;
const MARGIN = 12;

export class Popup {
    constructor(history, snippets, tab, {onChosen, onClosed, onEditSnippets}) {
        this._history = history;
        this._snippets = snippets;
        this._onChosen = onChosen;
        this._onClosed = onClosed;
        this._onEditSnippets = onEditSnippets;
        this._rows = [];
        this._selected = 0;

        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const light = St.Settings.get().color_scheme !== St.SystemColorScheme.PREFER_DARK;

        // Covers the whole stage so that a click anywhere outside closes the panel.
        this._overlay = new St.Widget({
            reactive: true,
            can_focus: true,
            width: global.stage.width,
            height: global.stage.height,
        });
        // Button events inside the panel must propagate: stopping them cancels
        // the click gesture of St.Button.
        this._overlay.connect('button-press-event', (_a, event) => {
            if (this._panel.contains(global.stage.get_event_actor(event)))
                return Clutter.EVENT_PROPAGATE;
            this.close();
            return Clutter.EVENT_STOP;
        });
        this._overlay.connect('captured-event', (_a, event) => this._onEvent(event));

        this._panel = new St.BoxLayout({
            style_class: `clip-panel ${light ? 'clip-light' : 'clip-dark'}`,
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
            width: WIDTH * scale,
            height: HEIGHT * scale,
        });
        this._overlay.add_child(this._panel);

        const header = new St.BoxLayout({style_class: 'clip-header'});
        this._tabs = {};
        for (const [name, label] of [['clipboard', 'Clipboard'], ['snippets', 'Snippets']]) {
            const button = new St.Button({label, style_class: 'clip-tab'});
            button.connect('clicked', () => this.showTab(name));
            header.add_child(button);
            this._tabs[name] = button;
        }
        header.add_child(new St.Widget({x_expand: true}));
        this._action = new St.Button({style_class: 'clip-clear'});
        this._action.connect('clicked', () => {
            if (this.tab === 'clipboard') {
                this._history.clearUnpinned();
            } else {
                this.close();
                this._onEditSnippets();
            }
        });
        header.add_child(this._action);
        this._panel.add_child(header);

        this._entry = new St.Entry({
            style_class: 'clip-search',
            hint_text: 'Search',
            can_focus: true,
            x_expand: true,
        });
        this._entry.clutter_text.connect('text-changed', () => {
            this._selected = 0;
            this.refresh();
        });
        this._panel.add_child(this._entry);

        this._list = new St.BoxLayout({
            style_class: 'clip-list',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        this._scroll = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            x_expand: true,
            y_expand: true,
            child: this._list,
        });
        this._panel.add_child(this._scroll);

        Main.layoutManager.uiGroup.add_child(this._overlay);
        this._place(MARGIN * scale);

        this._grab = Main.pushModal(this._overlay, {actionMode: Shell.ActionMode.POPUP});
        this._entry.grab_key_focus();
        this.showTab(tab);
    }

    showTab(tab) {
        this.tab = tab;
        for (const [name, button] of Object.entries(this._tabs)) {
            if (name === tab)
                button.add_style_class_name('clip-tab-active');
            else
                button.remove_style_class_name('clip-tab-active');
        }
        this._action.label = tab === 'clipboard' ? 'Clear all' : 'Edit…';
        this._selected = 0;
        this.refresh();
    }

    _place(margin) {
        const [x, y] = global.get_pointer();
        const area = Main.layoutManager.getWorkAreaForMonitor(
            Main.layoutManager.currentMonitor.index);
        const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
        this._panel.set_position(
            clamp(x, area.x + margin, area.x + area.width - this._panel.width - margin),
            clamp(y, area.y + margin, area.y + area.height - this._panel.height - margin));
    }

    refresh() {
        if (!this._grab)
            return;
        this._list.destroy_all_children();
        const items = this.tab === 'clipboard'
            ? this._history.search(this._entry.text)
            : searchSnippets(this._snippets, this._entry.text);
        this._rows = items.map((item, i) => this._row(item, i));
        this._rows.forEach(r => this._list.add_child(r.actor));

        if (this._rows.length === 0) {
            const empty = this.tab === 'clipboard'
                ? 'Nothing here yet.\nCopy something and it will show up.'
                : 'No snippets yet.\nPress Edit to add one.';
            this._list.add_child(new St.Label({
                text: this._entry.text ? 'No results' : empty,
                style_class: 'clip-empty',
                x_align: Clutter.ActorAlign.CENTER,
            }));
        }
        this._select(Math.min(this._selected, this._rows.length - 1));
    }

    _row(item, index) {
        const actor = new St.BoxLayout({
            style_class: 'clip-item',
            reactive: true,
            track_hover: true,
            x_expand: true,
        });
        actor.connect('notify::hover', () => {
            if (actor.hover)
                this._select(index, false);
        });

        if (item.text !== undefined) {
            const label = new St.Label({
                text: item.text.slice(0, 400).trim(),
                style_class: 'clip-text',
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            label.clutter_text.set({
                line_wrap: true,
                line_wrap_mode: Pango.WrapMode.WORD_CHAR,
                ellipsize: Pango.EllipsizeMode.END,
            });
            if (item.name) {
                const box = new St.BoxLayout({
                    orientation: Clutter.Orientation.VERTICAL,
                    x_expand: true,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                box.add_child(new St.Label({text: item.name, style_class: 'clip-name'}));
                box.add_child(label);
                actor.add_child(box);
            } else {
                actor.add_child(label);
            }
        } else {
            const image = thumbnail(item);
            // The scroll view gives rows their minimum height only.
            const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
            actor.style = `min-height: ${Math.max(58, Math.ceil(image.height / scale))}px;`;
            actor.add_child(image);
        }

        const buttons = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            y_align: Clutter.ActorAlign.CENTER,
        });
        actor.connect('button-release-event', (_a, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY ||
                buttons.contains(global.stage.get_event_actor(event)))
                return Clutter.EVENT_PROPAGATE;
            this._choose(item);
            return Clutter.EVENT_STOP;
        });
        const button = (icon, cls, name, action) => {
            const b = new St.Button({
                style_class: `clip-button ${cls}`,
                child: new St.Icon({icon_name: icon, icon_size: 16}),
                accessible_name: name,
            });
            b.connect('clicked', action);
            buttons.add_child(b);
        };
        // Snippets are changed in the settings only.
        if (this.tab === 'clipboard') {
            button('user-trash-symbolic', '', 'Delete', () => this._history.remove(item));
            button('view-pin-symbolic', item.pinned ? 'clip-pinned' : '',
                item.pinned ? 'Unpin' : 'Pin', () => this._history.togglePin(item));
        }
        actor.add_child(buttons);

        return {actor, item};
    }

    _select(index, scroll = true) {
        this._rows[this._selected]?.actor.remove_style_class_name('clip-selected');
        this._selected = Math.max(0, index);
        const actor = this._rows[this._selected]?.actor;
        if (!actor)
            return;
        actor.add_style_class_name('clip-selected');
        if (!scroll)
            return;

        // Rows have no size until the next layout pass.
        if (this._scrollId)
            return;
        this._scrollId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._scrollId = 0;
            const row = this._rows[this._selected]?.actor;
            const adj = this._scroll.vadjustment;
            if (row && adj) {
                if (row.y < adj.value)
                    adj.value = row.y;
                else if (row.y + row.height > adj.value + adj.page_size)
                    adj.value = row.y + row.height - adj.page_size;
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _onEvent(event) {
        if (event.type() !== Clutter.EventType.KEY_PRESS)
            return Clutter.EVENT_PROPAGATE;

        // The shortcut may still be held down: don't type it into the search.
        const repeated = (event.get_flags() & Clutter.EventFlags.FLAG_REPEATED) !== 0;
        if (repeated && !this._typed)
            return Clutter.EVENT_STOP;
        this._typed = true;

        const row = this._rows[this._selected];
        switch (event.get_key_symbol()) {
        case Clutter.KEY_Escape:
            this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Tab:
        case Clutter.KEY_ISO_Left_Tab:
            this.showTab(this.tab === 'clipboard' ? 'snippets' : 'clipboard');
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Down:
            this._select(Math.min(this._selected + 1, this._rows.length - 1));
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:
            this._select(this._selected - 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Return:
        case Clutter.KEY_KP_Enter:
            if (row)
                this._choose(row.item);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Delete:
            // While searching, Delete edits the search text.
            if (this._entry.text)
                return Clutter.EVENT_PROPAGATE;
            if (row && this.tab === 'clipboard')
                this._history.remove(row.item);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _choose(item) {
        this.close();
        this._onChosen(item);
    }

    close() {
        if (!this._grab)
            return;
        this._release();
        this._overlay.hide();
        // May run inside one of the overlay's own signal handlers.
        this._destroyId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._destroyId = 0;
            this.destroy();
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        this._release();
        if (this._destroyId)
            GLib.source_remove(this._destroyId);
        this._destroyId = 0;
        this._overlay?.destroy();
        this._overlay = null;
        this._onClosed?.();
        this._onClosed = null;
    }

    _release() {
        if (this._scrollId)
            GLib.source_remove(this._scrollId);
        this._scrollId = 0;
        if (this._grab)
            Main.popModal(this._grab);
        this._grab = null;
        this._rows = [];
    }
}
