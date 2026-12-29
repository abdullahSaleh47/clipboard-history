// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

const MAX_TEXT = 1024 * 1024;
const MAX_IMAGE = 16 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/bmp', 'image/webp'];
// Password managers set this so clipboard tools skip the content.
const SECRET_TYPE = 'x-kde-passwordManagerHint';

const MAX_SESSION = 32 * 1024 * 1024;

function hash(text) {
    return GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, text, -1);
}

function toJson(item) {
    return item.text !== undefined
        ? {text: item.text, pinned: item.pinned}
        : {mime: item.mime, data: GLib.base64_encode(item.bytes.toArray()), pinned: item.pinned};
}

function readJson(path) {
    try {
        const [, data] = GLib.file_get_contents(path);
        return JSON.parse(new TextDecoder().decode(data));
    } catch (e) {
        if (!e.matches?.(GLib.FileError, GLib.FileError.NOENT))
            console.error(`clipboard-history: cannot read ${path}: ${e}`);
        return null;
    }
}

function writeJson(path, value) {
    try {
        GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700);
        GLib.file_set_contents_full(path, new TextEncoder().encode(JSON.stringify(value)),
            GLib.FileSetContentsFlags.CONSISTENT, 0o600);
    } catch (e) {
        console.error(`clipboard-history: cannot save ${path}: ${e}`);
    }
}

export class History {
    constructor(settings, onChanged) {
        this._settings = settings;
        this._onChanged = onChanged;
        this._clipboard = St.Clipboard.get_default();
        this._serial = 0;
        this._items = [];
        this._pinnedFile = GLib.build_filenamev(
            [GLib.get_user_data_dir(), 'clipboard-history-local', 'pinned.json']);
        // The shell disables extensions when the screen locks. The history waits
        // here meanwhile: this folder is in memory and is emptied on logout.
        this._sessionFile = GLib.build_filenamev(
            [GLib.get_user_runtime_dir(), 'clipboard-history-local', 'session.json']);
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
        this._saveSession();
        this._items = [];
        this._onChanged = null;
        this._settings = null;
    }

    search(query) {
        const q = query.trim().toLowerCase();
        const found = q
            ? this._items.filter(i => i.text !== undefined && i.text.toLowerCase().includes(q))
            : this._items;
        return [...found.filter(i => i.pinned), ...found.filter(i => !i.pinned)];
    }

    remove(item) {
        this._items = this._items.filter(i => i !== item);
        this._changed(item.pinned);
    }

    togglePin(item) {
        item.pinned = !item.pinned;
        this._changed(true);
    }

    clearUnpinned() {
        this._items = this._items.filter(i => i.pinned);
        this._changed(false);
    }

    // A snippet is already saved, so it must not take a place in the history.
    copySnippet(snippet) {
        this._snippetText = snippet.text;
        this._clipboard.set_text(St.ClipboardType.CLIPBOARD, snippet.text);
    }

    copy(item) {
        this._snippetText = null;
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
                this._items = this._items.filter(i => i.pinned || i.text !== text);
                this._changed(false);
            });
            return;
        }

        const isText = types.some(t => t.startsWith('text/plain') || t === 'UTF8_STRING' || t === 'STRING');
        const mime = IMAGE_TYPES.find(t => types.includes(t));

        if (isText) {
            this._clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, text) => {
                if (text === this._snippetText)
                    return;
                if (serial === this._serial)
                    this._snippetText = null;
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
        if (serial === this._serial || !this._items.some(i => i.key === item.key))
            this._add(item);
    }

    _add(item) {
        const old = this._items.find(i => i.key === item.key);
        item.pinned = old?.pinned ?? false;
        this._items = [item, ...this._items.filter(i => i !== old)];

        let room = this._settings.get_int('max-items');
        this._items = this._items.filter(i => i.pinned || room-- > 0);
        this._changed(false);
    }

    _changed(save) {
        if (save)
            this._savePinned();
        this._onChanged?.();
    }

    _load() {
        const session = readJson(this._sessionFile);
        const saved = session?.items ??
            readJson(this._pinnedFile)?.map(i => ({...i, pinned: true})) ?? [];
        this._secretHash = session?.secretHash;
        this._items = saved.map(({text, mime, data, pinned}) => {
            const item = text !== undefined
                ? {key: `t:${text}`, text}
                : this._imageItem(mime, new GLib.Bytes(GLib.base64_decode(data)));
            return {...item, pinned};
        });
        if (session)
            GLib.unlink(this._sessionFile);
    }

    _savePinned() {
        writeJson(this._pinnedFile, this._items.filter(i => i.pinned).map(toJson));
    }

    _saveSession() {
        let room = MAX_SESSION;
        const kept = this._items.filter(i => {
            room -= i.pinned ? 0 : i.text?.length ?? i.bytes.get_size();
            return i.pinned || room >= 0;
        });
        writeJson(this._sessionFile, {items: kept.map(toJson), secretHash: this._secretHash});
    }
}
