const statusEl=document.querySelector("#status"), result=document.querySelector("#result");
let mode="text";
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>{
 document.querySelectorAll(".tab").forEach(x=>x.classList.remove("active"));b.classList.add("active");mode=b.dataset.mode;
 document.querySelector("#uploadTitle").textContent=mode==="text"?"أضف صورة أو فيديو مرجعياً":mode==="image"?"اختر صورة لتحريكها":"اختر فيديو تريد إكماله";
 document.querySelector("#media").accept=mode==="image"?"image/*":mode==="continue"?"video/*":"image/*,video/*";
}));
async function check(){try{const r=await fetch("/api/status");const d=await r.json();statusEl.textContent=d.connected?"المحرك متصل":"المحرك غير مربوط";statusEl.style.color=d.connected?"#86efac":"#fbbf24"}catch{statusEl.textContent="الخادم غير متاح"}}
document.querySelector("#media").addEventListener("change",e=>{const f=e.target.files[0];if(f)document.querySelector("#uploadTitle").textContent=f.name});
document.querySelector("#generate").addEventListener("click",async()=>{
 const prompt=document.querySelector("#prompt").value.trim();if(!prompt){result.textContent="اكتب وصف المشهد أولاً.";return}
 const btn=document.querySelector("#generate");btn.disabled=true;btn.textContent="جارٍ إرسال المهمة...";
 const data=new FormData();data.append("prompt",prompt);data.append("mode",mode);data.append("ratio",document.querySelector("#ratio").value);data.append("duration",document.querySelector("#duration").value);
 const f=document.querySelector("#media").files[0];if(f)data.append("image",f);
 // Node mapping is intentionally explicit because each ComfyUI model workflow differs.
 const node=prompt("أدخل رقم عقدة النص في ComfyUI workflow (اتركه فارغاً للإلغاء):");
 if(!node){btn.disabled=false;btn.textContent="✦ إنشاء الفيديو";return}
 data.append("promptNode",node);data.append("promptInput","text");
 try{const r=await fetch("/api/generate",{method:"POST",body:data});const d=await r.json();result.textContent=d.success?`${d.message} رقم المهمة: ${d.prompt_id}`:(d.error||"حدث خطأ.");}
 catch{result.textContent="تعذر الاتصال بالخادم."}
 btn.disabled=false;btn.textContent="✦ إنشاء الفيديو";
});
check();