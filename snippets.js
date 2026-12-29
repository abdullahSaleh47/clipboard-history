// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';

// Used by both the shell and the settings window, so no St or Gtk here.
export function readSnippets(settings) {
    return settings.get_value('snippets').deepUnpack().map(([name, text]) => ({name, text}));
}

export function writeSnippets(settings, snippets) {
    settings.set_value('snippets',
        new GLib.Variant('a(ss)', snippets.map(({name, text}) => [name, text])));
}

export function searchSnippets(snippets, query) {
    const q = query.trim().toLowerCase();
    return snippets.filter(s => `${s.name}\n${s.text}`.toLowerCase().includes(q));
}
