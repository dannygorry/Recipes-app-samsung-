// A hidden in-app browser for reading data that sites only give to their own pages:
// load a page, run a script in it, and get back what the script reports.
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

// Android's in-app browser normally adds "wv" to its identity, and some sites (Instagram) then treat it
// differently. Identify as ordinary Chrome on Android instead (in the reduced form Chrome itself uses).
export const BROWSER_UA =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';

type Job = {
  url: string;
  script: string;
  timeoutMs: number;
  userAgent: string;
  resolve: (message: string) => void;
  reject: (e: unknown) => void;
};
const queue: Job[] = [];
let wake: (() => void) | null = null;

// `script` runs once the page has loaded and must call window.ReactNativeWebView.postMessage(text) once.
// Pages are loaded one at a time.
export function runInHiddenPage(url: string, script: string, timeoutMs = 30000, userAgent = BROWSER_UA): Promise<string> {
  return new Promise((resolve, reject) => {
    queue.push({ url, script, timeoutMs, userAgent, resolve, reject });
    wake?.();
  });
}

// Render once, anywhere in the app. It shows nothing, and only loads a page while a job is running.
export function HiddenPageBridge() {
  const [job, setJob] = useState<Job | null>(null);
  const busy = useRef(false);
  const doneJob = useRef<Job | null>(null);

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
    const t = setTimeout(() => finish(() => job.reject(new Error('The page took too long to answer.'))), job.timeoutMs);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);

  // A page can report twice (e.g. if it reloads itself); only the first answer counts.
  function finish(settle: () => void): void {
    if (job) doneJob.current = job;
    settle();
    busy.current = false;
    setJob(null);
    setTimeout(() => wake?.(), 0);
  }

  if (!job) return null;
  const current: Job = job;

  return (
    <View pointerEvents="none" style={styles.hidden}>
      <WebView
        key={`${current.url}#${queue.length}`}
        source={{ uri: current.url }}
        injectedJavaScript={current.script}
        onMessage={(e: WebViewMessageEvent): void => {
          if (doneJob.current !== current) finish(() => current.resolve(e.nativeEvent.data));
        }}
        onError={(): void => {
          if (doneJob.current !== current) finish(() => current.reject(new Error("Couldn't load the page.")));
        }}
        // Every link goes through the check below. (Otherwise the library hands links that aren't web pages,
        // like TikTok's "open the app" links, to Android, which opens the TikTok / Instagram app.)
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={(req) => /^https?:/i.test(req.url)}
        setSupportMultipleWindows={false}
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
        mediaPlaybackRequiresUserAction
        userAgent={current.userAgent}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, left: -10, top: -10 },
});
