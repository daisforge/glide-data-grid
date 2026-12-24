import{R as e}from"./iframe-B7lXj1uY.js";import{D as n}from"./data-editor-all-Wx6y06sn.js";import{B as i,D as m,u as p,d as c}from"./utils-3qdmo_ws.js";import{S as u}from"./story-utils-DSd2RNsN.js";import"./preload-helper-C1FmrZbK.js";import"./image-window-loader-4gyfp5qu.js";import"./throttle-Cpoy5-eR.js";import"./marked.esm-CjYxKDFM.js";import"./flatten-XExXkPMF.js";import"./scrolling-data-grid-CIuCHDCF.js";import"./index-D_kXk1yT.js";import"./useResizeDetector-B-YxZpLc.js";const S={title:"Glide-Data-Grid/DataEditor Demos",decorators:[r=>e.createElement(u,null,e.createElement(i,{title:"Ten Million Cells",description:e.createElement(m,null,"Data grid supports over 10 million cells. Go nuts with it.")},e.createElement(r,null)))]},t=()=>{const{cols:r,getCellContent:a}=p(100);return e.createElement(n,{...c,rowMarkers:"number",getCellContent:a,columns:r,rows:1e5})};var o,l,s;t.parameters={...t.parameters,docs:{...(o=t.parameters)==null?void 0:o.docs,source:{originalSource:`() => {
  const {
    cols,
    getCellContent
  } = useMockDataGenerator(100);
  return <DataEditor {...defaultProps} rowMarkers="number" getCellContent={getCellContent} columns={cols} rows={100_000} />;
}`,...(s=(l=t.parameters)==null?void 0:l.docs)==null?void 0:s.source}}};const b=["TenMillionCells"];export{t as TenMillionCells,b as __namedExportsOrder,S as default};
