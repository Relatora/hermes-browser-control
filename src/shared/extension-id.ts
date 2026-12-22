/**
 * The extension's ID, fixed by the public `key` in manifest.json.
 *
 * Without that key Chrome derives the ID from the folder the extension was loaded from, so it
 * would differ on every machine and the bridge could not tell this extension from any other.
 */
export const EXTENSION_ID = 'njgmbbiageaneihnbojdaclmkklmbofk';
export const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;
