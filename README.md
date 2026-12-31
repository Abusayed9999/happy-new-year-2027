# Happy New Year 2027

A New Year greeting you scroll from midnight to daylight. Foil balloons float over a lake, fireworks go off when you tap the sky, and any name you type is spelled out in sparks.

Live: https://abusayed9999.github.io/happy-new-year-2027/

It asks for your name first, then opens with it in the title and in the sky.

`index.html` is one self-contained file and works offline.

## Send it to someone

The "Copy link" button makes a link that says who sent it. Your friend types their own name to open it:

    https://abusayed9999.github.io/happy-new-year-2027/#from-Rafi

## Change it

    npm install
    npm run build

Edit the files in `src/`; the build writes `index.html`.

## Blender sources

The balloons, skies, smoke and water are made by scripts in `blender/` (Blender 5.3).

    blender -b -P blender/sky.py -- night assets/sky/night.webp 3072 36

Swap `night` for `blue`, `sunrise` or `day`. `smoke` and `water` make the other textures.

## Earlier versions

- `versions/v1-midnight`: the first version, with a drawn sky
- `versions/v2-printed`: fireworks that print a poster
