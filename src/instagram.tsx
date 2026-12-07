// Optional Instagram login. The user logs in once in the app's own browser; after that a hidden
// browser asks Instagram for a post's caption and video, the same way instagram.com does.
// The password goes only to Instagram: the app never sees it, and only keeps the browser's cookies.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { AudioExtract } from '../modules/audio-extract';
import { creatorComments, parseInstagramBioLinks, parseInstagramComments } from './extraPage';
import { InstagramLoginError, instagramMediaId, parseInstagramMediaInfo, type InstagramPost } from './instagramPage';
import { BROWSER_UA, runInHiddenPage } from './pageBridge';
import { useTheme } from './theme';
import { Body, Display, IconButton, Label } from './ui';

const SITE = 'https://www.instagram.com';
const FLAG = 'instagram:connected';
const TIMEOUT_MS = 30000;

export function canUseInstagramLogin(): boolean {
  return Platform.OS === 'android';
}

// True if the app's browser holds an Instagram login.
export async function isInstagramConnected(): Promise<boolean> {
  if (!canUseInstagramLogin()) return false;
  if (AudioExtract) return AudioExtract.cookieNames(SITE).includes('sessionid');
  return (await AsyncStorage.getItem(FLAG)) === '1';
}

export async function disconnectInstagram(): Promise<void> {
  await AsyncStorage.removeItem(FLAG);
  await AudioExtract?.clearCookiesAsync();
}

// ---- Fetching posts with the login, through the hidden browser ----

export function fetchInstagramWithLogin(shortcode: string): Promise<InstagramPost> {
  let mediaId: string;
  try {
    mediaId = instagramMediaId(shortcode);
  } catch (e) {
    return Promise.reject(e);
  }
  // A tiny page on instagram.com, so the requests come from Instagram's own site with the login cookies.
  return runInHiddenPage(`${SITE}/robots.txt`, requestScript(mediaId), TIMEOUT_MS).then((raw) => {
    try {
      const msg = JSON.parse(raw);
      if (msg.error) throw new Error(`Couldn't reach Instagram (${msg.error}).`);
      const post = parseInstagramMediaInfo(msg.info.status, msg.info.body);
      const comments = msg.comments ? parseInstagramComments(msg.comments.body) : [];
      return {
        ...post,
        creatorComments: creatorComments(comments, post.author),
        bioLinks: msg.user ? parseInstagramBioLinks(msg.user.body) : [],
      };
    } catch (e) {
      // The login expired: forget it, so the app offers to connect again.
      if (e instanceof InstagramLoginError) disconnectInstagram().catch(() => {});
      throw e;
    }
  });
}

// The post, then its comments and the creator's profile (for bio links). Only the post is required.
function requestScript(mediaId: string): string {
  return `(function () {
  var h = { 'X-IG-App-ID': '936619743392459', 'X-Requested-With': 'XMLHttpRequest' };
  function get(path) {
    return fetch(path, { credentials: 'include', headers: h })
      .then(function (r) { return r.text().then(function (t) { return { status: r.status, body: t }; }); });
  }
  function opt(p) { return p.catch(function () { return null; }); }
  var out = {};
  get('/api/v1/media/${mediaId}/info/')
    .then(function (info) {
      out.info = info;
      var pk = null;
      try { pk = JSON.parse(info.body).items[0].user.pk; } catch (e) {}
      return Promise.all([
        opt(get('/api/v1/media/${mediaId}/comments/?can_support_threading=true')),
        pk ? opt(get('/api/v1/users/' + pk + '/info/')) : null,
      ]);
    })
    .then(function (rest) {
      if (rest) { out.comments = rest[0]; out.user = rest[1]; }
      window.ReactNativeWebView.postMessage(JSON.stringify(out));
    })
    .catch(function (e) { window.ReactNativeWebView.postMessage(JSON.stringify({ error: String(e) })); });
})();
true;`;
}

// ---- Logging in ----

// Reports, from inside the page, whether Instagram's logged-in marker cookie is there.
// (The login cookie itself is hidden from pages; the app also checks that one directly.)
const LOGIN_PROBE = `(function () {
  function report() {
    try {
      window.ReactNativeWebView.postMessage(/(^|; )ds_user_id=/.test(document.cookie) ? 'logged-in' : 'logged-out');
    } catch (e) {}
  }
  report();
  setInterval(report, 1000);
})();
true;`;

export function InstagramLoginScreen({ onDone }: { onDone: (connected: boolean) => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [connected, setConnected] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const doneRef = useRef(false);

  // Start from a clean slate, so half-finished earlier attempts can't confuse Instagram.
  useEffect(() => {
    (AudioExtract?.clearCookiesAsync() ?? Promise.resolve(false)).catch(() => {}).finally(() => setReady(true));
  }, []);

  function hasSession(): boolean {
    try {
      return AudioExtract?.cookieNames(SITE).includes('sessionid') ?? false;
    } catch {
      return false;
    }
  }

  async function markConnected() {
    if (doneRef.current) return;
    doneRef.current = true;
    setConnected(true);
    await AsyncStorage.setItem(FLAG, '1');
    setTimeout(() => onDone(true), 1500);
  }

  // Instagram changes screens inside the page after logging in, without a new page load,
  // so keep checking rather than waiting for one.
  useEffect(() => {
    if (connected || !ready) return;
    const t = setInterval(() => {
      if (hasSession()) markConnected();
    }, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, ready]);

  function done() {
    if (connected || hasSession()) {
      markConnected();
      return;
    }
    setHint("You're not logged in yet. Finish logging in on the Instagram page, then tap Done.");
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[styles.bar, { paddingTop: insets.top + 8, borderBottomColor: c.border }]}>
        <IconButton name="close" label="Close" onPress={() => onDone(connected)} />
        <View style={{ flex: 1 }}>
          <Display size={26}>Instagram</Display>
          <Label muted style={{ fontSize: 12 }}>
            {connected ? 'Connected' : 'Log in, then tap Done'}
          </Label>
        </View>
        {!connected && (
          <Pressable onPress={done} hitSlop={10} style={[styles.done, { backgroundColor: c.inverse }]}>
            <Label style={{ color: c.onInverse }}>Done</Label>
          </Pressable>
        )}
      </View>
      {hint && !connected && (
        <View style={[styles.hint, { backgroundColor: c.noteBg }]}>
          <Body style={{ fontSize: 14, lineHeight: 20 }}>{hint}</Body>
        </View>
      )}
      {connected ? (
        <View style={styles.connected}>
          <Display size={40}>Connected</Display>
          <Body muted style={{ textAlign: 'center', marginTop: 8 }}>
            Instagram recipes will now fill in on their own.
          </Body>
        </View>
      ) : !ready ? null : (
        <WebView
          source={{ uri: `${SITE}/accounts/login/` }}
          injectedJavaScript={LOGIN_PROBE}
          onMessage={(e) => {
            if (e.nativeEvent.data === 'logged-in') markConnected();
          }}
          // Keep everything in this page: don't try to open the Instagram app or new windows.
            // Every link goes through the check below. (Otherwise the library hands links that aren't web pages,
          // like "open the app" links, to Android, which opens the Instagram app.)
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={(req) => /^https?:/i.test(req.url)}
          setSupportMultipleWindows={false}
          javaScriptEnabled
          domStorageEnabled
          thirdPartyCookiesEnabled
          userAgent={BROWSER_UA}
          style={{ flex: 1 }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  done: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 },
  hint: { padding: 14 },
  connected: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
});
