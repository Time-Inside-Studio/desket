"""Finder layout for dmgbuild, run from the repository root."""
import os

app = defines['app']
files = [app]
symlinks = {'Applications': '/Applications'}
icon = os.path.join(app, 'Contents', 'Resources', 'Desket.icns')
background = os.path.abspath('tools/branding/dmg.png')
format = 'UDZO'
# Finder includes its 32-point title bar in the window height.
window_rect = ((160, 130), (680, 420 + 32))
icon_locations = {os.path.basename(app): (168, 166), 'Applications': (512, 166)}
icon_size = 112
text_size = 13
