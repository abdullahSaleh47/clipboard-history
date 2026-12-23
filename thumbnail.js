// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import St from 'gi://St';

const MAX_WIDTH = 250;
const MAX_HEIGHT = 110;

// Decoded once per item and kept on it, so reopening the panel is instant.
export function thumbnail(item) {
    const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
    try {
        item.thumb ??= GdkPixbuf.Pixbuf.new_from_stream_at_scale(
            Gio.MemoryInputStream.new_from_bytes(item.bytes),
            MAX_WIDTH * scale, MAX_HEIGHT * scale, true, null);
        const {width, height, rowstride, has_alpha: alpha} = item.thumb;
        const content = St.ImageContent.new_with_preferred_size(width, height);
        content.set_bytes(
            global.stage.context.get_backend().get_cogl_context(),
            item.thumb.read_pixel_bytes(),
            alpha ? Cogl.PixelFormat.RGBA_8888 : Cogl.PixelFormat.RGB_888,
            width, height, rowstride);
        return new St.Widget({
            content, width, height,
            content_gravity: Clutter.ContentGravity.RESIZE_ASPECT,
            x_expand: true,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
        });
    } catch (e) {
        console.error(`clipboard-history: cannot show image: ${e}`);
        return new St.Label({text: 'Image', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
    }
}
