# Writing pages

Open a page from **Spaces** to edit it. The editor shows the page as
readers will see it.

![The editor](images/editor.png)

## Blocks

A page is a list of blocks: paragraphs, headings, lists and so on. To add
one, type **/** at the start of an empty line (or press **+ Add block**) and
pick from the menu. Typing after the `/` filters it: `/code`, `/table`,
`/warn`.

| Block                             | Good for                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Text, headings                    | Headings appear in the page's table of contents                                                               |
| Bulleted, numbered and task lists | Steps, options, checklists                                                                                    |
| Quote, divider                    |                                                                                                               |
| Code                              | Commands and files, with syntax highlighting, a language and an optional file name. Readers get a Copy button |
| Note, Tip, Warning, Danger        | Callout boxes that stand out from the text                                                                    |
| Expandable section                | Hidden until clicked: hints, solutions, long details                                                          |
| Table                             |                                                                                                               |
| Image                             | Upload, or pick from the media library. Add alt text for people who can't see it                              |
| Video                             | A YouTube or Vimeo link                                                                                       |

Shortcuts:

- **Select text** to make it bold, italic, code, highlighted or a link.
- **Alt+Shift+↑ / ↓** moves the current block up or down (or use the arrow
  buttons at the top).
- Markdown-style typing works: `## ` starts a heading, `- ` a list,
  ` ``` ` a code block.
- **Ctrl+S** saves straight away (it also saves by itself as you type).

## The feature image

Above the title, **Add feature image** picks the picture shown on the
page's card on the home page and in its section. Pages without one show a
soft placeholder with the section's icon. A transparent PNG stays
transparent, so it blends with light and dark mode.

## Title and description

The description (under the title) is shown on the page, on its card, and in
search engines and link previews. Keep it to one sentence.

## Saving and publishing

Everything you type is saved as a **draft** within a second or two. Readers
don't see drafts.

- **Publish** makes the page live. After that, edits are saved as
  _unpublished changes_ until you press **Publish changes**.
- **Preview** shows the draft exactly as readers would see it.
- **Unpublish** takes the page off the site (it stays in the admin as a draft).
- **Schedule…** publishes it by itself at a date and time you choose. It
  publishes the content as it is when you schedule it.

The status next to the breadcrumbs always tells you where you are:
_Draft_, _Published_, _Unpublished changes_ or _Scheduled_.

If the same page is open in two tabs (or by two people), the second one to
save is told, instead of silently overwriting the other's work.

## More

The **More** menu has:

- **Page settings:** the web address (slug), tags and where the page sits
  in the tree. Changing the address of a published page keeps old links
  working.
- **History:** every published or scheduled version (the newest 50). Open
  one and choose **Restore to draft** to bring it back; readers see it once
  you publish.
- **Export Markdown:** download the page as a `.md` file.

## Importing Markdown

In a space, **Import Markdown** turns `.md` files into new draft pages.
Front matter (`title`, `description`), tables, task lists, GitHub-style
alerts (`> [!TIP]`), code blocks with file names, and YouTube or Vimeo
links on their own line are understood. Check each page, then publish it.

## Tags

Add tags in **Page settings**, separated by commas. Each tag gets its own
page on the site listing everything with that tag. Tags update as soon as
you save, without publishing.

## Images

Every uploaded image lands in **Media**. PNG, JPEG, WebP and GIF are
accepted, up to 10 MB by default (change it in **Settings → Uploads**).
Images are checked and re-saved on upload, and large ones are scaled down to
2400 pixels, so pages load fast. **Media** shows where each image is used
before you delete it.
