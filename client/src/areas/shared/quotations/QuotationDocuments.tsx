import { scanUploadedFile } from "@/lib/fileScan";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Download, ExternalLink, FileText, Loader2, Upload } from "lucide-react";
import { EmptyState, Panel } from "@/components/page";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import type { Quotation } from "./quotationTypes";

export async function uploadQuotationPdf(quotation:Quotation,file:File) {
  if(file.type!=="application/pdf"&&!file.name.toLowerCase().endsWith(".pdf"))throw new Error("Solo se permiten archivos PDF.");
  if(file.size<=0)throw new Error("El archivo está vacío.");
  if(file.size>10*1024*1024)throw new Error("El PDF no puede superar los 10 MB.");
  const path=`${quotation.company_id}/${quotation.numero_presupuesto}.pdf`;
  const {error:up}=await supabase.storage.from("quotations").upload(path,file,{upsert:true,contentType:"application/pdf"});
  if(up)throw up;
  await scanUploadedFile("quotations",path);
  const {error:attach}=await supabase.rpc("attach_quotation_document",{p_quotation_id:quotation.id,p_document_path:path});
  if(attach)throw attach;
  const {data:hash,error:hashError}=await supabase.functions.invoke("set-quotation-document-hash",{body:{quotationId:quotation.id}});
  if(hashError)throw hashError;
  if(!hash?.success||!hash?.documentSha256)throw new Error("No se pudo registrar el hash de seguridad del PDF.");
}

export default function QuotationDocuments({quotation,canManage,canRead,onChanged}:{quotation:Quotation;canManage:boolean;canRead:boolean;onChanged?:()=>void}) {
  const input=useRef<HTMLInputElement|null>(null);
  const [busy,setBusy]=useState(false);

  const upload=async(file:File)=>{
    if(!canManage)return;
    if(file.type!=="application/pdf"&&!file.name.toLowerCase().endsWith(".pdf"))return toast.error("Solo se permiten archivos PDF.");
    if(file.size<=0)return toast.error("El archivo está vacío.");
    if(file.size>10*1024*1024)return toast.error("El PDF no puede superar los 10 MB.");
    try{
      setBusy(true);
      await uploadQuotationPdf(quotation,file);
      toast.success("PDF del presupuesto sustituido correctamente.");onChanged?.();
    }catch(e:any){console.error("[QuotationDocuments] upload",e);toast.error(e?.message||"No se pudo adjuntar el PDF.");}
    finally{setBusy(false);if(input.current)input.current.value="";}
  };

  const open=async(download=false)=>{
    if(!canRead||!quotation.document_path)return;
    try{
      setBusy(true);
      const {data,error}=await supabase.storage.from("quotations").createSignedUrl(quotation.document_path,300,download?{download:`${quotation.numero_presupuesto}.pdf`}:undefined);
      if(error)throw error;if(!data?.signedUrl)throw new Error("No se pudo generar el enlace seguro del PDF.");
      if(download){const a=document.createElement("a");a.href=data.signedUrl;a.download=`${quotation.numero_presupuesto}.pdf`;a.target="_blank";a.rel="noopener noreferrer";document.body.appendChild(a);a.click();a.remove();}
      else window.open(data.signedUrl,"_blank","noopener,noreferrer");
    }catch(e:any){toast.error(e?.message||"No se pudo abrir el PDF.");}
    finally{setBusy(false);}
  };

  return <Panel title="Documento del presupuesto" description="PDF privado con acceso mediante URL firmada.">
    <input ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={e=>e.target.files?.[0]&&upload(e.target.files[0])}/>
    {quotation.document_path
      ?<div className="flex flex-col gap-3 rounded-lg border border-success-line bg-success-bg p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <FileText className="h-[18px] w-[18px] shrink-0 text-success" strokeWidth={1.75} aria-hidden="true"/>
          <div className="min-w-0"><p className="truncate text-[13px] font-semibold text-ink">{quotation.numero_presupuesto}.pdf</p><p className="text-xs text-success">{quotation.document_sha256?"PDF preparado para trazabilidad":"PDF asociado"}</p></div>
        </div>
        {canRead&&<div className="flex gap-2.5">
          <Button type="button" variant="secondary" size="sm" onClick={()=>open(false)} disabled={busy} aria-busy={busy}>{busy?<Loader2 className="animate-spin" aria-hidden="true"/>:<ExternalLink strokeWidth={1.75} aria-hidden="true"/>}Ver PDF</Button>
          <Button type="button" variant="secondary" size="sm" onClick={()=>open(true)} disabled={busy}><Download strokeWidth={1.75} aria-hidden="true"/>Descargar</Button>
        </div>}
      </div>
      :<EmptyState compact icon={FileText} title="Sin PDF adjunto" description={canManage?"Puedes adjuntarlo desde la gestión del presupuesto.":"Este presupuesto no tiene documento disponible."} action={canManage?<Button type="button" size="sm" onClick={()=>input.current?.click()}><Upload strokeWidth={1.75} aria-hidden="true"/>Adjuntar PDF</Button>:undefined}/>}
  </Panel>;
}
