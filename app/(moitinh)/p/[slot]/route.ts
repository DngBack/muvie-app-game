/**
 * QR in sẵn trong kịch bản 《Mối Tình Thiên Niên Kỷ》 trỏ về /p/1 … /p/6.
 * Máy đã giữ vai trong một phòng Mối Tình → vào thẳng; chưa có → nhập mã phòng (chọn sẵn nhân vật).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slot: string }> }) {
  const { slot } = await params;
  const n = /^[1-6]$/.test(slot) ? slot : "";
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mối Tình Thiên Niên Kỷ</title>
<script>
(function(){
  var all = {}; try { all = JSON.parse(localStorage.getItem("muvie.player.sessions") || "{}"); } catch (e) {}
  var list = Object.keys(all).map(function(k){ return all[k]; }).filter(function(s){ return s.scenarioId === "moitinh"; }).sort(function(a,b){ return b.at - a.at; });
  var mine = list.filter(function(s){ return !"${n}" || s.seat === "${n}"; })[0];
  location.replace(mine ? "/g/moitinh/" + mine.code + "/play" : "/join${n ? `?seat=${n}` : ""}");
})();
</script>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
