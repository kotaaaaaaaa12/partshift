"use strict";

/* ============================================================
   PDF書き出し（A4・高解像度ラスタ）
   ============================================================ */
function svgToImage(svg){
  return new Promise(function(resolve,reject){
    svg.setAttribute("xmlns","http://www.w3.org/2000/svg");
    var xml=new XMLSerializer().serializeToString(svg);
    var url=URL.createObjectURL(new Blob([xml],{type:"image/svg+xml;charset=utf-8"}));
    var img=new Image();
    img.onload=function(){ URL.revokeObjectURL(url); resolve(img); };
    img.onerror=function(){ URL.revokeObjectURL(url); reject(new Error("svg")); };
    img.src=url;
  });
}
/* JPEGページ群から最小構成のPDFを組み立てる */
function buildPdf(jpegDataUrls, imgW, imgH){
  var enc=new TextEncoder(), parts=[], offsets=[], length=0;
  function push(data){
    var bytes=(typeof data==="string")?enc.encode(data):data;
    parts.push(bytes); length+=bytes.length;
  }
  function obj(num, body){
    offsets[num]=length;
    push(num+" 0 obj\n"); push(body); push("\nendobj\n");
  }
  var pageCount=jpegDataUrls.length;
  var totalObjs=2+pageCount*3;
  push("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
  obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
  var kids=[];
  for(var i=0;i<pageCount;i++) kids.push((3+i*3)+" 0 R");
  obj(2,"<< /Type /Pages /Kids ["+kids.join(" ")+"] /Count "+pageCount+" >>");
  jpegDataUrls.forEach(function(dataUrl,i){
    var pageObj=3+i*3, contentObj=4+i*3, imageObj=5+i*3;
    obj(pageObj,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] "
      +"/Resources << /XObject << /Im0 "+imageObj+" 0 R >> >> "
      +"/Contents "+contentObj+" 0 R >>");
    var content="q 595.28 0 0 841.89 0 0 cm /Im0 Do Q\n";
    obj(contentObj,"<< /Length "+content.length+" >>\nstream\n"+content+"endstream");
    var b64=dataUrl.split(",")[1], bin=atob(b64);
    var bytes=new Uint8Array(bin.length);
    for(var j=0;j<bin.length;j++) bytes[j]=bin.charCodeAt(j);
    offsets[imageObj]=length;
    push(imageObj+" 0 obj\n<< /Type /XObject /Subtype /Image /Width "+imgW
      +" /Height "+imgH+" /ColorSpace /DeviceRGB /BitsPerComponent 8 "
      +"/Filter /DCTDecode /Length "+bytes.length+" >>\nstream\n");
    push(bytes);
    push("\nendstream\nendobj\n");
  });
  var xrefPos=length;
  var xref="xref\n0 "+(totalObjs+1)+"\n0000000000 65535 f \n";
  for(var n=1;n<=totalObjs;n++){
    xref+=("0000000000"+offsets[n]).slice(-10)+" 00000 n \n";
  }
  push(xref+"trailer\n<< /Size "+(totalObjs+1)+" /Root 1 0 R >>\n"
    +"startxref\n"+xrefPos+"\n%%EOF\n");
  return new Blob(parts,{type:"application/pdf"});
}
function downloadPdf(){
  var conv=viewConv(), btn=$("dlPdf");
  if(!window.Vex){ showError("PDFを作成できませんでした"); return; }
  var origHtml=btn.innerHTML;
  btn.disabled=true; btn.textContent="作成中…";
  var PAGE_W=2480, PAGE_H=3508, MARGIN_X=180, HEADER_H=310, BOTTOM=150;
  var contentW=PAGE_W-MARGIN_X*2;
  /* 1段分の高さ（描画単位）×段数×2（scale）＝1システムの実高さ */
  var staffCount=conv.staves?conv.staves.length:1;
  var perStaffH=staffCount>1?165:175;
  var pdfScale=2*0.8*densityFactor(conv);
  var SYSTEM_H=perStaffH*staffCount*pdfScale;
  var systemsPerPage=Math.max(1,Math.floor((PAGE_H-HEADER_H-BOTTOM)/SYSTEM_H));
  /* 実際の段組みでページを割る（小節幅が可変なため。ラベル幅も差し引く） */
  var allSystems=layoutSystems(0, conv.measures,
                               contentW/pdfScale-scoreLabelWidth(conv),
                               staffSegments(conv), conv);
  var pageRanges=[];
  for(var si=0;si<allSystems.length;si+=systemsPerPage){
    var chunk=allSystems.slice(si,si+systemsPerPage);
    var first=chunk[0][0].measure;
    var lastSys=chunk[chunk.length-1];
    pageRanges.push({start:first,
                     count:lastSys[lastSys.length-1].measure-first+1});
  }
  if(!pageRanges.length) pageRanges.push({start:0,count:0});
  var pages=pageRanges.length;
  var dstK=keyName(conv.dstKey.fifths,conv.dstKey.minor);
  var title=state.song.name.replace(/\.(mid|midi)$/i,"");
  var mixed=!partLabel(state.converted) && hasMixedInst(conv);
  var sub=mixed
    ? conv.staves.map(function(st){return st.label;}).join(" ・ ")
      +" ・ "+state.song.timeSig.num+"/"+state.song.timeSig.den
      +" ・ BPM "+state.song.bpm
    : (partLabel(state.converted)||conv.dst.name)+" ・ "+dstK.jp
      +(conv.dstKey.fifths? "（"+dstK.sig+"）":"")
      +" ・ "+state.song.timeSig.num+"/"+state.song.timeSig.den
      +" ・ BPM "+state.song.bpm;
  var off=document.createElement("div");
  off.style.cssText="position:absolute;left:-99999px;top:0;width:"+contentW+"px;background:#fff";
  document.body.appendChild(off);

  function renderPage(page){
    var range=pageRanges[page];
    renderScoreInto(off,{width:contentW/pdfScale, startMeasure:range.start,
                         count:range.count, systemH:perStaffH, scale:pdfScale, conv:conv});
    var svg=off.querySelector("svg");
    return svgToImage(svg).then(function(img){
      var canvas=document.createElement("canvas");
      canvas.width=PAGE_W; canvas.height=PAGE_H;
      var c=canvas.getContext("2d");
      c.fillStyle="#ffffff"; c.fillRect(0,0,PAGE_W,PAGE_H);
      c.fillStyle="#171717"; c.textBaseline="alphabetic";
      c.font="700 56px 'Noto Sans JP','Hiragino Kaku Gothic ProN',sans-serif";
      c.fillText(title, MARGIN_X, 150, contentW);
      c.font="400 36px 'Noto Sans JP','Hiragino Kaku Gothic ProN',sans-serif";
      c.fillStyle="#525252";
      c.fillText(sub, MARGIN_X, 215, contentW);
      c.drawImage(img, MARGIN_X, HEADER_H, contentW, img.height*(contentW/img.width));
      if(pages>1){
        c.font="400 32px sans-serif"; c.fillStyle="#8a8a8a"; c.textAlign="center";
        c.fillText((page+1)+" / "+pages, PAGE_W/2, PAGE_H-70);
        c.textAlign="left";
      }
      return canvas.toDataURL("image/jpeg",0.92);
    });
  }
  var fontsReady=(document.fonts&&document.fonts.ready)?document.fonts.ready:Promise.resolve();
  fontsReady.then(function(){
    var chain=Promise.resolve(), images=[];
    for(var p=0;p<pages;p++){
      (function(page){
        chain=chain.then(function(){ return renderPage(page); })
          .then(function(data){ images.push(data); });
      })(p);
    }
    return chain.then(function(){ return images; });
  }).then(function(images){
    var blob=buildPdf(images, PAGE_W, PAGE_H);
    var base=title.replace(/[\\/:*?"<>|]/g,"_");
    var a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download=base+"_"+conv.dst.id+(state.staffFilter>=0?"_part"+(state.staffFilter+1):"")+".pdf";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(a.href); },4000);
  }).catch(function(){
    showError("PDFを作成できませんでした");
  }).then(function(){
    off.remove();
    btn.disabled=false; btn.innerHTML=origHtml;
  });
}
