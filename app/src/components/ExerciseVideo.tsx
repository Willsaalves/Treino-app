import { useState } from "react";
import { ActivityIndicator, Linking, View } from "react-native";
import { WebView } from "react-native-webview";
import { C } from "./ui";

// O YouTube exige que o player embutido tenha uma origem (Referer); sem isso aparece "erro 153".
const ORIGIN = "https://treino.app/";

const html = (videoId: string) => `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;padding:0;background:#000;height:100%;overflow:hidden}iframe{position:absolute;inset:0;width:100%;height:100%;border:0}</style>
</head><body>
<iframe src="https://www.youtube-nocookie.com/embed/${videoId}?rel=0&playsinline=1&modestbranding=1"
  referrerpolicy="strict-origin-when-cross-origin"
  allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>
</body></html>`;

/** Player do YouTube dentro do app (16:9). Links para fora do player abrem no app do YouTube. */
export function ExerciseVideo({ videoId }: { videoId: string }) {
  const [loading, setLoading] = useState(true);
  return (
    <View style={{ borderRadius: 20, overflow: "hidden", backgroundColor: "#000", aspectRatio: 16 / 9 }}>
      <WebView
        key={videoId}
        source={{ html: html(videoId), baseUrl: ORIGIN }}
        style={{ backgroundColor: "#000" }}
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        mediaPlaybackRequiresUserAction={false}
        setSupportMultipleWindows={false}
        javaScriptEnabled
        scrollEnabled={false}
        onLoadEnd={() => setLoading(false)}
        onShouldStartLoadWithRequest={(req) => {
          const url = req.url;
          if (url.startsWith(ORIGIN) || url.startsWith("about:") || url.startsWith("data:")) return true;
          if (/youtube(-nocookie)?\.com\/embed\//.test(url) || req.isTopFrame === false) return true;
          // Clique no logo / "assistir no YouTube": abre fora do app
          Linking.openURL(url);
          return false;
        }}
      />
      {loading && (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={C.onPrimary} />
        </View>
      )}
    </View>
  );
}
