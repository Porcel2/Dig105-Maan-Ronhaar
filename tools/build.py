"""Builds prototype/index.html from the source files.

Order: the supabase-js library (vendored), the public config, the prototype screens,
then api.js (backend calls) and live.js (connects the screens to the backend).
Without a filled in config the app runs in demo mode, exactly as before.
"""
from pathlib import Path
root=Path(__file__).resolve().parent.parent/"prototype"
shell=(root/"src"/"shell.html").read_text()
vendor=(root/"vendor"/"supabase-js-2.49.4.js").read_text()
order=["config.js","svc.js","expat.js","provider.js","legal.js","help.js","present.js","api.js","live.js","more.js","complaints.js","real.js","stripe.js","uistrings.js","i18n.js","teacher.js"]
scripts="\n<script>\n"+vendor+"\n</script>"+"".join("\n<script>\n"+(root/"src"/f).read_text()+"\n</script>" for f in order)
out=shell.replace("</script>\n</body>","</script>"+scripts+"\n</body>")
(root/"index.html").write_text(out)
print("built prototype/index.html",len(out),"bytes")

# Teacher page: the public config is inlined so the page can call the demo reset on its own
cfg=(root/"src"/"config.js").read_text()
teacher=(root/"src"/"teacher.html").read_text().replace("/*KODU_CONFIG*/",cfg)
(root/"teacher.html").write_text(teacher)
print("built prototype/teacher.html",len(teacher),"bytes")
