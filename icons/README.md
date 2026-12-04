# The app icon

Two files here are the icon. Every other copy in the repo is generated from them.

- `icon.svg`: the icon, on the macOS icon grid (an 824px tile, centred on 1024, with a drop shadow). The comment at its top explains its parts.
- `icon-display.png`: the icon rendered in 3D, for the website and anywhere it's shown large. It's the tile alone on transparency, 2048px. `render-display-icon.py` makes it in Blender.

`icon-avatar.png` is also rendered by that script but isn't a source for anything: it's the profile picture for social media, 1024px. The tile's surface fills the square and the stars and cursor are shrunk (`AVATAR_SCALE` in the script) so they sit inside the circle most sites crop avatars to. Upload it by hand when it changes.

## Changing the icon

1. Edit `icon.svg` by hand, by asking an AI, or in a vector app. Keep its ids and keep the paths written with absolute `M`, `L`, `C` and `Z` commands, because the other tools read them. To move or resize a star, change the numbers in its `translate(x y) scale(width/2 height/2)`.
2. If the shapes or their positions changed, re-render the 3D versions. It reads the tile, stars and cursor from `icon.svg`. Its materials, colours and lights are set in the script. Add `-- display` or `-- avatar` to render only one.

   ```sh
   /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
       --python icons/render-display-icon.py
   ```

3. Run `bun run generate-icons` and open the preview page it prints. It shows every generated file at its real size on light and dark, and the macOS 26 Liquid Glass icon in each appearance.
4. Re-run `website/scripts/compose-images.mjs` (see its header comment), which builds the OG image and the README header with the icon in them.
5. Re-render the website's intro video (`bun run video` in `website/`). Its brand reveal turns the caret into the icon's cursor, so if the cursor moved, update its position in `website/video/chapters/why.js` first.

The generator needs Xcode. It and Blender use the GPU, so run them from a normal terminal, not a sandbox.

## What gets generated

`scripts/generate-icons.ts` writes:

- `src-tauri/icons/`: every file `bundle.icon` lists in `src-tauri/tauri.conf.json`. The PNGs, `icon.icns` and `icon.ico` come from `tauri icon`. `Assets.car` is the icon macOS 26+ uses: the script builds an Icon Composer document from the SVG's stars and cursor and compiles it with Xcode's `actool`. macOS draws it as Liquid Glass, in the Dark, Clear and Tinted appearances too. It also holds flattened images that macOS 12–15 show. `icon.icns` stays as the fallback.
- `website/public/`: `favicon.png`, `favicon.ico` and `apple-touch-icon.png`, cropped to the tile so they aren't lost in the grid's margin.
- `website/src/assets/icon.png`: the 3D render at 512px. The site's header, footer and logo use it, and so do the OG image, the README header and the intro video.
