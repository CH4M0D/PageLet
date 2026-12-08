/**
 * The page editor: feature image, title, description and block content, autosaved as a
 * draft. Publishing makes the saved draft what readers see.
 *
 * The server renders everything the editor needs into data-* attributes on
 * [data-editor] (see src/views/admin/pages/edit.eta).
 */
import { Editor } from '@tiptap/core';
import { ApiError, callApi, type PageStatus } from './api.js';
import { createAutosave, ConflictError, type SaveStatus } from './autosave.js';
import { attachBlockBar } from './block-bar.js';
import { blockItems } from './blocks.js';
import { editorExtensions } from './extensions.js';
import { createFormatBar } from './format-bar.js';
import { createMediaPicker } from './media-picker.js';
import { createScheduleDialog, formatDateTime } from './schedule.js';
import type { VideoDetails } from './video.js';
import { parseVideoUrl } from '../../src/content/video.js';
import {
  imageFiles,
  uploadImage,
  UploadError,
  type UploadedMedia,
} from '../shared/upload-image.js';

const root = document.querySelector<HTMLElement>('[data-editor]');
if (root) start(root);

function parse<T>(json: string | undefined, fallback: T): T {
  try {
    return json ? (JSON.parse(json) as T) : fallback;
  } catch {
    return fallback;
  }
}

function start(root: HTMLElement): void {
  const data = root.dataset;
  const labels = parse<Record<string, string>>(data.labels, {});
  const stateLabels = parse<Record<string, string>>(data.stateLabels, {});
  const label = (key: string): string => labels[key] ?? key;
  const pageId = data.pageId ?? '';
  const csrf = data.csrf ?? '';
  let version = Number(data.version);

  /** Finds a required element of the expected kind; a mismatch is a template bug. */
  const $ = <T extends Element>(selector: string, kind: new () => T): T => {
    const element = root.querySelector(selector);
    if (!(element instanceof kind)) throw new Error(`Editor markup is missing ${selector}`);
    return element;
  };
  const title = $('[data-title]', HTMLTextAreaElement);
  const description = $('[data-description]', HTMLTextAreaElement);
  const saveStatus = $('[data-save-status]', HTMLElement);
  const stateLabel = $('[data-state-label]', HTMLElement);
  const message = $('[data-message]', HTMLElement);
  const publishButton = $('[data-publish]', HTMLButtonElement);
  const unpublishButton = $('[data-unpublish]', HTMLButtonElement);
  const scheduleButton = $('[data-schedule-open]', HTMLButtonElement);
  const previewLink = $('[data-preview]', HTMLAnchorElement);
  const viewLink = $('[data-view]', HTMLAnchorElement);

  const notice = $('[data-notice]', HTMLElement);
  const noticeText = $('[data-notice-text]', HTMLElement);
  const noticeView = $('[data-notice-view]', HTMLAnchorElement);

  const showMessage = (text: string): void => {
    message.textContent = text;
    message.hidden = text === '';
  };

  // A short confirmation after publishing or unpublishing. It goes away by
  // itself, or as soon as the page is edited again.
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const hideNotice = (): void => {
    clearTimeout(noticeTimer);
    notice.hidden = true;
  };
  const showNotice = (text: string, withViewLink: boolean): void => {
    noticeText.textContent = text;
    noticeView.hidden = !withViewLink;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(hideNotice, 8000);
  };

  let state: PageStatus['state'] = 'draft';
  let publishAt: number | null = null;
  /** The publish button says what it would do, or that there's nothing to do. */
  const labelPublishButton = (hasUnsavedEdits: boolean): void => {
    const upToDate = state === 'published' && !hasUnsavedEdits;
    publishButton.textContent = label(
      state === 'draft'
        ? 'publish'
        : state === 'scheduled'
          ? 'publishNow'
          : upToDate
            ? 'upToDate'
            : 'publishChanges',
    );
    publishButton.disabled = upToDate;
  };

  const showState = (status: PageStatus): void => {
    version = status.version;
    state = status.state;
    publishAt = status.publishAt;
    const scheduled = state === 'scheduled' && publishAt !== null;
    stateLabel.className = `status status--${state}`;
    stateLabel.textContent =
      (stateLabels[state] ?? state) + (scheduled ? ` · ${formatDateTime(publishAt ?? 0)}` : '');
    labelPublishButton(false);
    // Readers can see the page only when it is live; a scheduled page isn't yet.
    const live = state === 'published' || state === 'changes';
    unpublishButton.hidden = state === 'draft';
    unpublishButton.textContent = label(state === 'scheduled' ? 'cancelSchedule' : 'unpublish');
    viewLink.hidden = !live;
    // A live page can't be scheduled: that would hide it until the chosen time.
    scheduleButton.hidden = live;
    scheduleButton.textContent = label(state === 'scheduled' ? 'schedule.change' : 'schedule.open');
  };

  // Images: chosen in a dialog from the "/" menu, or dropped or pasted in.
  const picker = createMediaPicker({ csrf, label });
  const imageNode = (media: UploadedMedia) => ({
    type: 'image',
    attrs: {
      src: media.url,
      alt: media.alt,
      naturalWidth: media.width,
      naturalHeight: media.height,
    },
  });
  const uploadInto = async (files: File[], at?: number): Promise<void> => {
    showMessage('');
    for (const file of files) {
      showNotice(label('image.uploading'), false);
      try {
        const media = await uploadImage(file, csrf);
        const chain = editor.chain().focus();
        (at === undefined
          ? chain.insertContent(imageNode(media))
          : chain.insertContentAt(at, imageNode(media))
        ).run();
        showNotice(label('image.uploaded'), false);
      } catch (error) {
        hideNotice();
        showMessage(
          error instanceof UploadError && error.message ? error.message : label('image.failed'),
        );
      }
    }
  };

  const languages = parse<Record<string, string>>(data.languages, {});
  const formatBar = createFormatBar(label);
  const editor = new Editor({
    element: $('[data-editor-surface]', HTMLElement),
    extensions: editorExtensions({
      placeholder: label('placeholder'),
      blocks: blockItems(label, {
        chooseImage: (target) => {
          void picker.choose().then((media) => {
            if (media) target.chain().focus().insertContent(imageNode(media)).run();
            else target.commands.focus();
          });
        },
      }),
      noResults: label('noResults'),
      formatBar: formatBar.element,
      code: {
        languages,
        labels: {
          language: label('block.language'),
          filename: label('block.filename'),
          filenamePlaceholder: label('block.filenamePlaceholder'),
        },
      },
      video: {
        label,
        lookup: async (url) =>
          (await callApi<{ video: VideoDetails }>('POST', '/admin/api/videos', csrf, { url }))
            .video,
      },
    }),
    content: parse<object>(data.doc, { type: 'doc', content: [] }),
    // The CSP blocks inline <style>; editor.css carries these rules instead.
    injectCSS: false,
    editorProps: {
      handlePaste: (view, event) => {
        const files = imageFiles(event.clipboardData?.files);
        if (files.length > 0) {
          void uploadInto(files);
          return true;
        }
        // A video link pasted on an empty line becomes a video block.
        const text = event.clipboardData?.getData('text/plain').trim() ?? '';
        const { $from, empty } = view.state.selection;
        const emptyLine =
          empty && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0;
        if (!emptyLine || !/^https?:\/\//i.test(text) || !parseVideoUrl(text)) return false;
        editor
          .chain()
          .focus()
          .insertContent({ type: 'video', attrs: { url: text, lookup: true } })
          .run();
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const files = imageFiles(event.dataTransfer?.files);
        if (files.length === 0) return false;
        event.preventDefault();
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        void uploadInto(files, at);
        return true;
      },
      attributes: {
        'aria-label': label('contentLabel'),
        'aria-multiline': 'true',
        role: 'textbox',
      },
    },
  });
  formatBar.attach(editor);
  attachBlockBar($('[data-block-bar]', HTMLElement), editor, label);

  // The feature image: the address of an uploaded file, or null.
  const featureBox = $('[data-feature-image]', HTMLElement);
  const featureFrame = $('[data-feature-image-frame]', HTMLElement);
  const featureImg = $('[data-feature-image-img]', HTMLImageElement);
  const featureChoose = $('[data-feature-image-choose]', HTMLButtonElement);
  const featureRemove = $('[data-feature-image-remove]', HTMLButtonElement);
  $('[data-feature-image-actions]', HTMLElement).hidden = false;
  const initialImage = featureBox.dataset.src ?? '';
  let featureImage: string | null = initialImage === '' ? null : initialImage;
  const showFeatureImage = (): void => {
    featureFrame.hidden = featureImage === null;
    featureRemove.hidden = featureImage === null;
    if (featureImage) featureImg.src = featureImage;
    else featureImg.removeAttribute('src');
    featureChoose.textContent =
      (featureImage ? featureChoose.dataset.labelChange : featureChoose.dataset.labelAdd) ?? '';
  };
  featureChoose.addEventListener('click', () => {
    void picker.choose().then((media) => {
      if (!media) return;
      featureImage = media.url;
      showFeatureImage();
      changed();
    });
  });
  featureRemove.addEventListener('click', () => {
    featureImage = null;
    showFeatureImage();
    changed();
    featureChoose.focus();
  });

  const draft = () => ({
    title: title.value,
    description: description.value,
    doc: editor.getJSON(),
    image: featureImage,
  });
  // What the server has. The editor tidies the stored document as it starts
  // (an empty page gets its first empty line, for one); that alone must not
  // save, or merely opening the page in a second tab would make the first
  // conflict. So the copy is taken once the editor is ready, and until then
  // nothing counts as an edit.
  let savedCopy: string | null = null;
  const changed = (): void => {
    if (savedCopy !== null && JSON.stringify(draft()) !== savedCopy) autosave.changed();
  };
  editor.on('create', () => {
    savedCopy = JSON.stringify(draft());
  });

  const autosave = createAutosave({
    save: async () => {
      const body = draft();
      const status = await callApi<PageStatus>('PUT', `/admin/api/pages/${pageId}/draft`, csrf, {
        ...body,
        baseVersion: version,
      });
      savedCopy = JSON.stringify(body);
      showState(status);
    },
    onStatus: (status: SaveStatus) => {
      saveStatus.textContent = label(`status.${status}`);
      saveStatus.dataset.status = status;
      if (status === 'unsaved') {
        // New edits are something to publish (publishing saves them first).
        labelPublishButton(true);
        hideNotice();
      } else if (status === 'conflict') {
        // Freeze this tab: saving now would overwrite the other changes.
        showMessage(label('status.conflict'));
        editor.setEditable(false);
        title.readOnly = true;
        description.readOnly = true;
        featureChoose.disabled = true;
        featureRemove.disabled = true;
        publishButton.disabled = true;
      }
    },
  });
  editor.on('update', changed);

  // Title and description grow with their text, like the content below.
  for (const area of [title, description]) {
    const grow = (): void => {
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight}px`;
    };
    area.addEventListener('input', () => {
      grow();
      changed();
    });
    // One line only: Enter moves on instead of adding a line break.
    area.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (area === title) description.focus();
      else editor.commands.focus('start');
    });
    grow();
  }

  const act = async (action: 'publish' | 'unpublish'): Promise<void> => {
    showMessage('');
    hideNotice();
    const wasScheduled = state === 'scheduled';
    const button = action === 'publish' ? publishButton : unpublishButton;
    const idleText = button.textContent;
    button.textContent = label(action === 'publish' ? 'publishing' : 'unpublishing');
    button.setAttribute('aria-busy', 'true');
    publishButton.disabled = true;
    unpublishButton.disabled = true;
    try {
      await autosave.flush();
      button.textContent = idleText;
      showState(await callApi<PageStatus>('POST', `/admin/api/pages/${pageId}/${action}`, csrf));
      showNotice(
        label(
          action === 'publish'
            ? 'publishedNow'
            : wasScheduled
              ? 'scheduleCancelled'
              : 'unpublishedNow',
        ),
        action === 'publish',
      );
    } catch (error) {
      button.textContent = idleText;
      if (error instanceof ApiError) showMessage(error.message);
      else if (!(error instanceof ConflictError)) showMessage(label('status.failed'));
      if (!(error instanceof ConflictError)) labelPublishButton(true);
    } finally {
      button.removeAttribute('aria-busy');
      unpublishButton.disabled = false;
    }
  };
  publishButton.addEventListener('click', () => void act('publish'));
  unpublishButton.addEventListener('click', () => void act('unpublish'));

  const schedule = createScheduleDialog({
    dialog: $('[data-schedule-dialog]', HTMLDialogElement),
    label,
    submit: async (at) => {
      // What gets scheduled is the saved draft, so save first.
      await autosave.flush();
      showState(
        await callApi<PageStatus>('POST', `/admin/api/pages/${pageId}/schedule`, csrf, { at }),
      );
      showMessage('');
      showNotice(label('scheduledNow').replace('{date}', formatDateTime(at)), false);
    },
  });
  scheduleButton.addEventListener('click', () => {
    hideNotice();
    schedule.open(publishAt);
  });

  // The preview shows the saved draft: save first. The tab is opened right
  // away (browsers block pop-ups opened later) and pointed at the preview after.
  previewLink.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const tab = window.open('', '_blank');
    const go = (): void => {
      if (!tab) window.location.assign(previewLink.href);
      else tab.location.href = previewLink.href;
    };
    if (tab) tab.opener = null;
    autosave.flush().then(go, go);
  });

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      autosave.flush().catch(() => undefined);
    }
  });

  showState({
    state: (data.state ?? 'draft') as PageStatus['state'],
    version,
    publishAt: data.publishAt ? Number(data.publishAt) : null,
  });
  saveStatus.textContent = label('status.saved');
  // Start where writing starts: an empty title first, then empty content.
  if (title.value === '') title.focus();
  else if (editor.isEmpty) editor.commands.focus('start');
}
