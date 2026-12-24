// Compare the actual browser distribution with the December C5/C6 files.
import assert from "node:assert/strict";
import {criarClienteCnpj as create, validarCnpj} from "../../data/exports/autocomplete-2026-12/assets/client.js";
export async function compare(cases,url){
 const api=create({
   indice:url,url:"ativos",urlInativos:"inativos",
   fetch: async (input,init)=>{
     if(input===url)return fetch(input,init);
     const [base,...parts]=input.split("/");
     assert(["ativos","inativos"].includes(base));
     const file=Bun.file("data/exports/"+base+"-2026-12/assets/"+parts.join("/"));
     return new Response(file);
   }
 });
 const offline=create({indice:Bun.file("tmp/range-cep/pages.bin")});
 const counts={};
 for(const [id,row] of cases){
   assert(validarCnpj(id));
   const summary=await api.buscarResumoCnpj(id);
   assert.deepEqual(summary,await offline.buscarResumoCnpj(id));
   const full=await api.buscarCnpjCompleto(id);
   const status=summary?.situacao_cadastral;
   counts[status??"absent"]=(counts[status??"absent"]??0)+1;
   if(!row){assert.equal(summary,null);assert.equal(full,null);continue;}
   assert(full && summary);
   assert.equal(status,full.situacao_cadastral??"02");
   for(const [key,v] of Object.entries(summary)){
     if(key==="situacao_cadastral")continue;
     const expected=key==="data_situacao_cadastral" && full[key]==="1901-01-01"?null:full[key];
     assert.equal(v,expected,id+" "+key);
   }
 }
 console.log("Unified client",counts);
}
