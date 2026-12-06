// Optional Instagram login. The user logs in once in the app's own browser; after that a hidden
// browser asks Instagram for a post's caption and video, the same way instagram.com does.
// The password goes only to Instagram: the app never sees it, and only keeps the browser's cookies.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { AudioExtract } from '../modules/audio-extract';
import { InstagramLoginError, instagramMediaId, parseInstagramMediaInfo, type InstagramPost } from './instagramPage';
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

// ---- Fetching posts with the login, through a hidden browser ----

type Job = {
  shortcode: string;
  mediaId: string;
  resolve: (post: InstagramPost) => void;
  reject: (e: unknown) => void;
};
const queue: Job[] = [];
let wake: (() => void) | null = null;

export function fetchInstagramWithLogin(shortcode: string): Promise<InstagramPost> {
  return new Promise((resolve, reject) => {
    let mediaId: string;
    try {
      mediaId = instagramMediaId(shortcode);
    } catch (e) {
      reject(e);
      return;
    }
    queue.push({
      shortcode,
      mediaId,
      resolve,
      reject: (e) => {
        // The login expired: forget it, so the app offers to connect again.
        if (e instanceof InstagramLoginError) disconnectInstagram().catch(() => {});
        reject(e);
      },
    });
    wake?.();
  });
}

// Asks the API from inside instagram.com, so the browser sends the login cookies itself.
function requestScript(mediaId: string): string {
  return `(function () {
  fetch('/api/v1/media/${mediaId}/info/', {
    credentials: 'include',
    headers: { 'X-IG-App-ID': '936619743392459', 'X-Requested-With': 'XMLHttpRequest' },
  })
    .then(function (r) { return r.text().then(function (t) { return { status: r.status, body: t }; }); })
    .then(function (res) { window.ReactNativeWebView.postMessage(JSON.stringify(res)); })
    .catch(function (e) { window.ReactNativeWebView.postMessage(JSON.stringify({ error: String(e) })); });
})();
true;`;
}

// Render once, anywhere in the app. It shows nothing and only loads a page while a post is being fetched.
export function InstagramBridge() {
  const [job, setJob] = useState<Job | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    const next = () => {
      if (busy.current) return;
      const j = queue.shift();
      if (!j) return;
      busy.current = true;
      setJob(j);
    };
    wake = next;
    next();
    return () => {
      wake = null;
    };
  }, []);

  useEffect(() => {
    if (!job) return;
    const t = setTimeout(() => finish(() => job.reject(new Error('Instagram took too long to answer.'))), TIMEOUT_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);

  function finish(settle: () => void) {
    settle();
    busy.current = false;
    setJob(null);
    setTimeout(() => wake?.(), 0);
  }

  if (!job) return null;

  function onMessage(e: WebViewMessageEvent) {
    if (!job) return;
    try {
      const msg = JSON.parse(e.nativeEvent.data);
      if (msg.error) throw new Error(`Couldn't reach Instagram (${msg.error}).`);
      const post = parseInstagramMediaInfo(msg.status, msg.body);
      finish(() => job.resolve(post));
    } catch (err) {
      finish(() => job.reject(err));
    }
  }

  return (
    <View pointerEvents="none" style={styles.hidden}>
      <WebView
        key={job.shortcode}
        // A tiny page on instagram.com, so the request comes from Instagram's own site.
        source={{ uri: `${SITE}/robots.txt` }}
        injectedJavaScript={requestScript(job.mediaId)}
        onMessage={onMessage}
        onError={() => finish(() => job.reject(new Error("Couldn't reach Instagram.")))}
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
      />
    </View>
  );
}

// ---- Logging in ----

export function InstagramLoginScreen({ onDone }: { onDone: (connected: boolean) => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [connected, setConnected] = useState(false);
  const doneRef = useRef(false);

  async function check() {
    if (doneRef.current) return;
    const ok = AudioExtract ? AudioExtract.cookieNames(SITE).includes('sessionid') : false;
    if (!ok) return;
    doneRef.current = true;
    setConnected(true);
    await AsyncStorage.setItem(FLAG, '1');
    setTimeout(() => onDone(true), 1200);
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[styles.bar, { paddingTop: insets.top + 8, borderBottomColor: c.border }]}>
        <IconButton name="close" label="Close" onPress={() => onDone(connected)} />
        <View style={{ flex: 1 }}>
          <Display size={26}>Instagram</Display>
          <Label muted style={{ fontSize: 12 }}>
            {connected ? 'Connected' : 'Log in to let Recipe Reels read posts'}
          </Label>
        </View>
      </View>
      {connected ? (
        <View style={styles.connected}>
          <Display size={40}>Connected</Display>
          <Body muted style={{ textAlign: 'center', marginTop: 8 }}>
            Instagram recipes will now fill in on their own.
          </Body>
        </View>
      ) : (
        <WebView
          source={{ uri: `${SITE}/accounts/login/` }}
          onNavigationStateChange={() => check()}
          onLoadEnd={() => check()}
          javaScriptEnabled
          domStorageEnabled
          thirdPartyCookiesEnabled
          style={{ flex: 1 }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, left: -10, top: -10 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  connected: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
});
