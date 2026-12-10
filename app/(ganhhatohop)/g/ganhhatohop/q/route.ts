/**
 * Đích của mã QR in sẵn (không gắn với phòng nào):
 *  ?c=<nhân vật> → về màn nhập mã phòng, chọn sẵn nhân vật.
 *  ?ad=<mã>      → lưu mã quảng cáo rồi mở phòng Gánh hát gần nhất máy này đang chơi.
 */
export function GET() {
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gánh hát ô hợp</title>
<script>
(function(){
  var q = new URLSearchParams(location.search), c = q.get("c"), ad = q.get("ad");
  var all = {}; try { all = JSON.parse(localStorage.getItem("muvie.player.sessions") || "{}"); } catch (e) {}
  var mine = Object.keys(all).map(function(k){ return all[k]; }).filter(function(s){ return s.scenarioId === "ganhhatohop"; }).sort(function(a,b){ return b.at - a.at; })[0];
  if (ad) {
    try { localStorage.setItem("ghoh.pendingAd", JSON.stringify(ad.toUpperCase())); } catch (e) {}
    location.replace(mine ? "/g/ganhhatohop/" + mine.code + "/play" : "/join");
    return;
  }
  if (c && mine && mine.seat === c) { location.replace("/g/ganhhatohop/" + mine.code + "/play"); return; }
  location.replace("/join" + (c ? "?seat=" + encodeURIComponent(c) : ""));
})();
</script>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
