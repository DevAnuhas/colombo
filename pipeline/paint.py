"""Colours, facade styles and roof kinds, and the ring layout the tiles expect."""

import numpy as np

from common import unit

# Wall paint by zone: warm colonial cream in Fort, sun-faded house paint in Pettah, pale plaster elsewhere.
CREAM = ["#efe3c4", "#f2ead6", "#e9d8b0", "#e6cfa0", "#f4eee0", "#dcbd8e", "#ead9bd", "#d8c3a0"]
PLASTER = ["#e9e2d0", "#efe9dc", "#e3d6b8", "#dfd2b4", "#e8dcc4", "#dcd8cc", "#cfcabd", "#e6cfa8", "#d3dbd8", "#e5cdbb"]
FADED = ["#d9b36c", "#86aaa5", "#c9896a", "#8fb0c4", "#dccfa8", "#b6c08c", "#cf9d97", "#e6dab9", "#9caabb", "#d6a251", "#c4d1c6",
         "#e2c4a0", "#b98f7c", "#efe4c8"]
CONCRETE = ["#c9c6be", "#bdbab2", "#d6d2c8", "#b9b6ae", "#d8cfbd", "#e0ddd4"]
GLASS = ["#5f8296", "#5b8791", "#7e8a90", "#6b7f8c", "#8a8f8c", "#4f7480", "#74838a"]
BALCONY = ["#e2e2dd", "#d9dcdb", "#e6dfd0", "#cfd3d2", "#ddd3c2"]
SHED = ["#a9adac", "#8f9b9e", "#b7b2a6", "#7f9095", "#9c8f80", "#6f8c98"]
TILE_ROOF = ["#a5593c", "#94502f", "#b0673f", "#85472f", "#9c6040", "#7b4a37"]
SHEET_ROOF = ["#8d9496", "#a3684f", "#6f8590", "#9a9c98", "#7a8f7f", "#b0aca2", "#8a5a48"]
SLAB_ROOF = ["#b5b1a7", "#a5a29a", "#c0bbb0", "#98968f"]
KIOSK = ["#2f8fb5", "#e0a02f", "#3f9a68", "#c8503c", "#efe6d0", "#d27a98", "#efe6d0", "#4c7fc0"]  # food stalls on the Green are painted to be seen
NAMED = {"silver": "#b8bcc0", "white": "#eeeeea", "fuchsia": "#a8407c", "green": "#5d8a5f", "gold": "#c9a13b", "blue": "#4a6f9c"}
# Keep in sync with web/src/kit/styles.ts.
# 0 is a footprint that only collides: its model is drawn by the app.
STYLE = {"plaster": 1, "glass": 2, "ribbon": 3, "shop": 4, "shed": 5, "colonial": 6, "balcony": 7, "brick": 8, "stall": 9}
WALL = {"plaster": PLASTER, "glass": GLASS, "ribbon": CONCRETE, "shop": FADED, "shed": SHED, "colonial": CREAM, "balcony": BALCONY,
        "brick": ["#b23a36"], "stall": KIOSK}
FLAT, TILED, SHEETED, BARE = 0, 1, 2, 3  # roof kinds: slab with parapet, pitched tile, pitched sheet, slab without parapet

STALL_ROOF = ["#c9d2d4", "#a83e32", "#2f6f9c", "#3b7f56"]


def pick(palette, key, salt):
    return palette[int(unit(key, salt) * len(palette))]


def rgb(color):
    color = NAMED.get(color, color)
    return [int(color[i:i + 2], 16) for i in (1, 3, 5)] if color.startswith("#") and len(color) == 7 else None


def ring(coords, ccw):
    """Rounded open ring; exteriors run counter-clockwise in (x, z), which makes walls face outwards."""
    c = np.round(np.asarray(coords)[:-1], 2)
    area = np.sum(c[:, 0] * np.roll(c[:, 1], -1) - np.roll(c[:, 0], -1) * c[:, 1])
    return c if (area > 0) == ccw else c[::-1]
