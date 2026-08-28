/**
 * Makes the toolbar button — and the keyboard shortcut bound to it — open and
 * close the side panel.
 *
 * MV3 service workers are torn down whenever they go idle, so this runs at the
 * top level on every start rather than only on install. Setting the same
 * behaviour twice is harmless.
 */
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error('Margin: could not enable the toolbar toggle.', error));
