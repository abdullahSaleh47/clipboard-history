// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

const MAX_TEXT = 1024 * 1024;
const MAX_IMAGE = 16 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/bmp', 'image/webp'];
// Password managers set this so clipboard tools skip the content.
const SECRET_TYPE = 'x-kde-passwordManagerHint';

// Items live at module level: the shell disables extensions while the screen is
// locked, and the history should survive that. Unpinned items are never written
// to disk, so they are gone after logging out, as on Windows.
let items = [];
let loaded = false;

const dir = GLib.build_filenamev([GLib.get_user_data_dir(), 'clipboard-history-local']);
const file = GLib.build_filenamev([dir, 'pinned.json']);

function hash(text) {
    return GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, text, -1);
}

export class History {
    constructor(settings, onChanged) {
        this._settings = settings;
        this._onChanged = onChanged;
        this._clipboard = St.Clipboard.get_default();
        this._serial = 0;
        this._load();

        this._selection = global.display.get_selection();
        this._ownerId = this._selection.connect('owner-changed', (_s, type) => {
            if (type === Meta.SelectionType.SELECTION_CLIPBOARD)
                this._read();
        });
        this._read();
    }

    destroy() {
        this._selection.disconnect(this._ownerId);
        this._destroyed = true;
        this._onChanged = null;
    }

    search(query) {
        const q = query.trim().toLowerCase();
        const found = q
            ? items.filter(i => i.text !== undefined && i.text.toLowerCase().includes(q))
            : items;
        return [...found.filter(i => i.pinned), ...found.filter(i => !i.pinned)];
    }

    remove(item) {
        items = items.filter(i => i !== item);
        this._changed(item.pinned);
    }

    togglePin(item) {
        item.pinned = !item.pinned;
        this._changed(true);
    }

    clearUnpinned() {
        items = items.filter(i => i.pinned);
        this._changed(false);
    }

    copy(item) {
        if (item.text !== undefined)
            this._clipboard.set_text(St.ClipboardType.CLIPBOARD, item.text);
        else
            this._clipboard.set_content(St.ClipboardType.CLIPBOARD, item.mime, item.bytes);
    }

    _read() {
        const serial = ++this._serial;
        const types = this._clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD);
        if (types.includes(SECRET_TYPE)) {
            // When the password manager lets go of the clipboard, the shell offers
            // the same text again without the hint. Remember its hash to skip that.
            this._clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, text) => {
                if (this._destroyed || !text)
                    return;
                this._secretHash = hash(text);
                items = items.filter(i => i.pinned || i.text !== text);
                this._changed(false);
            });
            return;
        }

        const isText = types.some(t => t.startsWith('text/plain') || t === 'UTF8_STRING' || t === 'STRING');
        const mime = IMAGE_TYPES.find(t => types.includes(t));

        if (isText) {
            this._clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, text) => {
                if (!this._destroyed && text?.trim() && text.length <= MAX_TEXT &&
                    hash(text) !== this._secretHash)
                    this._addRead(serial, {key: `t:${text}`, text});
            });
        } else if (mime) {
            this._clipboard.get_content(St.ClipboardType.CLIPBOARD, mime, (_c, bytes) => {
                const size = bytes?.get_size() ?? 0;
                // The shell frees its bytes after this callback, so keep a copy.
                if (!this._destroyed && size > 0 && size <= MAX_IMAGE)
                    this._addRead(serial, this._imageItem(mime, new GLib.Bytes(bytes.toArray())));
            });
        }
    }

    _imageItem(mime, bytes) {
        const sum = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes);
        return {key: `i:${sum}`, mime, bytes};
    }

    // Between two copies the shell briefly offers the older text again, and that
    // read can finish last. It must not move the older item back to the top.
    _addRead(serial, item) {
        if (serial === this._serial || !items.some(i => i.key === item.key))
            this._add(item);
    }

    _add(item) {
        const old = items.find(i => i.key === item.key);
        item.pinned = old?.pinned ?? false;
        items = [item, ...items.filter(i => i !== old)];

        let room = this._settings.get_int('max-items');
        items = items.filter(i => i.pinned || room-- > 0);
        this._changed(false);
    }

    _changed(save) {
        if (save)
            this._save();
        this._onChanged?.();
    }

    _load() {
        if (loaded)
            return;
        loaded = true;
        try {
            const [, data] = GLib.file_get_contents(file);
            items = JSON.parse(new TextDecoder().decode(data)).map(i => {
                const item = i.text !== undefined
                    ? {key: `t:${i.text}`, text: i.text}
                    : this._imageItem(i.mime, new GLib.Bytes(GLib.base64_decode(i.data)));
                return {...item, pinned: true};
            });
        } catch (e) {
            if (!e.matches?.(GLib.FileError, GLib.FileError.NOENT))
                console.error(`clipboard-history: cannot read ${file}: ${e}`);
        }
    }

    _save() {
        const data = items.filter(i => i.pinned).map(i => i.text !== undefined
            ? {text: i.text}
            : {mime: i.mime, data: GLib.base64_encode(i.bytes.toArray())});
        try {
            GLib.mkdir_with_parents(dir, 0o700);
            GLib.file_set_contents_full(file, new TextEncoder().encode(JSON.stringify(data)),
                GLib.FileSetContentsFlags.CONSISTENT, 0o600);
        } catch (e) {
            console.error(`clipboard-history: cannot save ${file}: ${e}`);
        }
    }
}
