# Appearance

**Appearance** in the admin changes how the public site looks. The preview
on the right updates as you change things; readers see the changes once you
press **Save appearance**.

![The Appearance screen with its live preview](images/appearance.png)

## Logo and favicon

- **Logo:** shown at the top of every page, about 32 pixels tall, so a wide,
  simple image works best. A transparent PNG looks right in both light and
  dark mode. If your logo already includes the name, turn off _Show the
  site name next to the logo_.
- **Favicon:** the small icon in browser tabs and on phone home screens. Use
  a square image, at least 180 × 180 pixels.

## Colours

The **accent colour** is used for links, buttons and the reading-progress
line. PageLet works out a darker version for light mode and a lighter one
for dark mode, so text always stays easy to read. If your colour is too
light to read, it says so and adjusts it.

## Fonts

| Choice                     | Feel                                                            |
| -------------------------- | --------------------------------------------------------------- |
| **Hyperlegible** (default) | Atkinson Hyperlegible Next: letters that are easy to tell apart |
| **Plex**                   | IBM Plex Sans and Mono: neutral and technical                   |
| **Classic**                | Source Serif 4: feels like a book                               |
| **System**                 | Each reader's own fonts. Nothing extra to download              |

All fonts are served from your own server: readers' browsers never contact
a font service.

## Home page

| Choice                        | Shows                                               |
| ----------------------------- | --------------------------------------------------- |
| **Sections and latest pages** | Section cards, then the newest pages as cards       |
| **Sections only**             | Just the sections. Good for documentation           |
| **Latest pages first**        | Newest pages at the top, like a blog, then sections |

## Footer

A short line of text (like `© 2026 Your Name`) and up to 6 links (your
GitHub, a contact address, a page on this site), and whether to show the
"Powered by PageLet" line.

## Light and dark

The default (light, dark, or follow the reader's device) is chosen in the
setup wizard. Readers can switch for themselves with the button at the top
right; their choice is remembered in their browser.

## Custom CSS

For people who know CSS: **Advanced: custom CSS** is added after the
site's own styles, on the public site only, so a mistake can't break the
admin.
