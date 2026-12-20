# ScrollRill — scroll-driven animation for the web

ScrollRill is a JavaScript engine for **scroll-driven image-sequence animation**. The frame follows the page as you scroll down or back up. Use it for product showcases, interactive landing pages, and visual storytelling.

[Download the demo](https://github.com/sjhhftgu/scrollrill/archive/refs/heads/main.zip) · [Инструкция по подключению](sdk/ПОДКЛЮЧЕНИЕ.md) · [Сборка из своих кадров](sdk/СВОИ-КАДРЫ.md)

## Try the demo

1. Download and unpack the full ZIP.
2. On Windows, double-click `start-demo.cmd`. On macOS or Linux, run `python3 start-demo.py` from the repository root. The local demo requires Python 3.
3. Scroll down and back up to see the animation follow the page. GitHub's file preview does not run the demo.

## How it works

- **Scroll-controlled playback:** Scroll position maps to frame position in both directions. The adapter works with CSS `position: sticky` and uses normal page scrolling, without intercepting the mouse wheel or touch gestures.
- **Two media paths:** Build with PNG frames, or use an optional AVC MP4 track with a PNG fallback.
- **Bring your own frames:** The included builder assembles your numbered, equally sized PNGs into a self-contained page. Python 3.9+ is needed for this build step, not for visitors. The optional MP4 build also needs FFmpeg and ffprobe.

For integration, start with the example in `sdk/`. The scroll adapter is designed for normal vertical document scrolling, not nested scrolling panels. This is a preview; no public reuse license has been selected.

## По-русски

**ScrollRill** привязывает покадровую анимацию к прокрутке сайта: вниз кадры идут вперёд, вверх — назад. Подходит для демонстрации товара, лендингов и интерактивных историй.

[Скачай ZIP](https://github.com/sjhhftgu/scrollrill/archive/refs/heads/main.zip), распакуй его целиком и запусти `start-demo.cmd` на Windows или `python3 start-demo.py` на macOS и Linux. Для запуска демо нужен Python 3.

[Подключение к сайту](sdk/ПОДКЛЮЧЕНИЕ.md) · [Как собрать анимацию из своих PNG](sdk/СВОИ-КАДРЫ.md)
