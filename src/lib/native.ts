// What Bodybuilder does differently inside its Android / iOS app (mobile/, see docs/MOBILE.md).
// The app is a Capacitor shell that loads this same website, so everything here is reached through the bridge the
// shell adds to the page (window.Capacitor). In an ordinary browser none of it runs.

type Listener = { remove: () => void };
type Listenable = { addListener: (event: string, handler: (data: never) => void) => Promise<Listener> | Listener };
type Plugins = {
  App?: Listenable & { getLaunchUrl: () => Promise<{ url?: string } | undefined>; minimizeApp: () => Promise<void> };
  Browser?: Listenable & { open: (o: { url: string; toolbarColor?: string }) => Promise<void>; close: () => Promise<void> };
  Share?: { share: (o: { title?: string; text?: string; url?: string; dialogTitle?: string }) => Promise<unknown> };
  Haptics?: { notification: (o: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void> };
  CapacitorBarcodeScanner?: { scanBarcode: (o: Record<string, unknown>) => Promise<{ ScanResult: string }> };
  SplashScreen?: { hide: () => Promise<void> };
};
type Bridge = { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: Plugins };

const bridge = () => (window as unknown as { Capacitor?: Bridge }).Capacitor;
const plugins = (): Plugins => bridge()?.Plugins ?? {};

/** True inside the Android or iOS app, false in a browser. */
export const isNativeApp = () => Boolean(bridge()?.isNativePlatform?.());

/** Pages a link from outside (a QR code, an email, the return from a payment) may open inside the app.
 *  Keep in step with the App Links in mobile/android/app/src/main/AndroidManifest.xml and APP_LINK_PATHS in server/src/app.js. */
const LINKABLE = /^\/(checkin\/|g\/|reset$|settings$|invoice\/|login$)/;

/** The in-app path a link points at, or null when it is not one of ours. */
export function appPath(link: string | undefined): string | null {
  if (!link) return null;
  try {
    const url = new URL(link);
    return url.origin === window.location.origin && LINKABLE.test(url.pathname) ? url.pathname + url.search : null;
  } catch { return null; }
}

// A link that opened the app is handed to the router (App.tsx), so the page changes without a reload and the
// back button returns to where the person was. A link that arrives before the router is ready waits here.
let follow: ((path: string) => void) | null = null;
let waiting: string | null = null;
function go(path: string) {
  if (path === window.location.pathname + window.location.search) return;
  if (follow) follow(path); else waiting = path;
}
/** The router registers itself here to open links that arrive from outside the app. Returns the undo. */
export function onAppLink(handler: (path: string) => void) {
  follow = handler;
  if (waiting) { const path = waiting; waiting = null; handler(path); }
  return () => { if (follow === handler) follow = null; };
}

/** Wires the app shell to the website. Called once at start; does nothing in a browser. */
export function initNative() {
  if (!isNativeApp()) return;
  const { App, Browser, SplashScreen } = plugins();
  SplashScreen?.hide().catch(() => {});
  if (!App) return;
  // A link that opens the app (entrance QR scanned with the phone camera, reset link, return from a payment).
  const open = (link: string | undefined) => {
    const path = appPath(link);
    if (!path) return;
    Browser?.close().catch(() => {}); // the payment page, if that is where the link came from
    go(path);
  };
  App.addListener('appUrlOpen', ((e: { url: string }) => open(e.url)) as (data: never) => void);
  App.getLaunchUrl().then((launch) => open(launch?.url)).catch(() => {});
  // Android's back button: one page back, and out of the app from its first page. The phone does not count pages
  // the app opened by itself (a link from outside), so the router's own position (history.state.idx) is checked too.
  App.addListener('backButton', ((e: { canGoBack: boolean }) => {
    const depth = Number((window.history.state as { idx?: number } | null)?.idx) || 0;
    if (e.canGoBack || depth > 0) window.history.back(); else App.minimizeApp().catch(() => {});
  }) as (data: never) => void);
}

/**
 * Opens a payment page (Razorpay). In a browser this leaves the site, as before, and never returns.
 * In the app the page opens in a browser sheet on top of the app, where UPI apps and saved cards work, and the
 * promise resolves when the person closes it or the payment sends them back, so the caller can refresh.
 */
export function openPaymentPage(url: string): Promise<void> {
  const { Browser } = plugins();
  if (!isNativeApp() || !Browser) { window.location.href = url; return new Promise(() => {}); }
  return new Promise((resolve) => {
    let handle: Listener | undefined;
    const done = () => { handle?.remove(); document.removeEventListener('visibilitychange', seen); resolve(); };
    // iOS and Android both report the sheet closing; coming back to the app is the fallback when a payment
    // finished in a UPI app or the phone's own browser instead.
    const seen = () => { if (document.visibilityState === 'visible') window.setTimeout(done, 400); };
    Promise.resolve(Browser.addListener('browserFinished', done as (data: never) => void)).then((h) => { handle = h; }).catch(() => {});
    Browser.open({ url, toolbarColor: '#0a0b0d' }).then(() => window.setTimeout(() => document.addEventListener('visibilitychange', seen), 1000)).catch(() => { window.location.href = url; });
  });
}

/** Shares a link through the phone's share sheet (WhatsApp, Messages…). False when there is nothing to share with. */
export async function shareLink(title: string, url: string): Promise<boolean> {
  try {
    const { Share } = plugins();
    if (isNativeApp() && Share) { await Share.share({ title, text: title, url, dialogTitle: 'Share' }); return true; }
    if (navigator.share) { await navigator.share({ title, url }); return true; }
    return false;
  } catch { return true; } // the person closed the share sheet
}

/** True when the phone's camera scanner can be offered (the app only). */
export const canScan = () => isNativeApp() && Boolean(plugins().CapacitorBarcodeScanner);

/** Opens the phone's camera scanner and returns what it read, or null when the person cancels. */
export async function scanCode(instructions: string, qrOnly = true): Promise<string | null> {
  const scanner = plugins().CapacitorBarcodeScanner;
  if (!scanner) return null;
  try {
    // hint 0 = QR codes, 17 = any code; camera 1 = back; orientation 3 = follows the phone.
    const out = await scanner.scanBarcode({ hint: qrOnly ? 0 : 17, scanInstructions: instructions, scanButton: false, scanText: ' ', cameraDirection: 1, scanOrientation: 3 });
    return out?.ScanResult?.trim() || null;
  } catch { return null; }
}

/** A short vibration: a check-in went through, or it was refused. */
export function buzz(type: 'SUCCESS' | 'ERROR') {
  if (isNativeApp()) plugins().Haptics?.notification({ type }).catch(() => {});
}
