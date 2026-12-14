// Narration for the three examples, one sentence per entry. The ids (and the order) match the storyboard; the text is what is
// spoken AND what the caption shows. Any module that exports { id: sentence } objects works with chunks.mjs and omnivoice.mjs,
// which read every string value, so one module can feed audio generation for a whole batch of videos.
// Keep sentences short and plain: one idea each, no codes or abbreviations the voice may misread.

export const quickTour = {
  '1.1': 'Taskboard shows the sprint in three columns: to do, in progress, and done.',
  '2.1': 'To add work, open New task, type a title, and choose a priority.',
  '3.1': 'Create it, and the card lands at the bottom of the To do column.',
  '4.1': 'Move a card forward with its arrow, and the progress bar follows along.',
};

export const cinematic = {
  '1.1': 'This tour zooms in on the parts we talk about.',
  '1.2': 'The board is split into three columns.',
  '2.1': 'In the New task dialog, the title is required.',
  '2.2': 'Pick a priority, then create the task.',
  '3.1': 'Dark mode lives in Settings.',
};

export const phone = {
  '1.1': 'On a desktop, Taskboard shows all three columns side by side.',
  '2.1': 'On a phone, the columns stack, and the same actions are one tap away.',
};
