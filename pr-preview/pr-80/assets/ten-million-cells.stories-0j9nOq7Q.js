import{R as e}from"./iframe-DDQZ5ZdN.js";import{D as n}from"./data-editor-all-_3YbkbhQ.js";import{B as i,D as m,u as p,d as c}from"./utils-CCpE6H1X.js";import{S as u}from"./story-utils-BvQrch9S.js";import"./preload-helper-C1FmrZbK.js";import"./image-window-loader-CK2lBNah.js";import"./throttle-CnksmEWH.js";import"./marked.esm-B59Lgxmx.js";import"./flatten-BIqjfgXd.js";import"./scrolling-data-grid-CJT9mgZB.js";import"./index-D_kXk1yT.js";import"./useResizeDetector-C8LmyFKQ.js";const S={title:"Glide-Data-Grid/DataEditor Demos",decorators:[r=>e.createElement(u,null,e.createElement(i,{title:"Ten Million Cells",description:e.createElement(m,null,"Data grid supports over 10 million cells. Go nuts with it.")},e.createElement(r,null)))]},t=()=>{const{cols:r,getCellContent:a}=p(100);return e.createElement(n,{...c,rowMarkers:"number",getCellContent:a,columns:r,rows:1e5})};var o,l,s;t.parameters={...t.parameters,docs:{...(o=t.parameters)==null?void 0:o.docs,source:{originalSource:`() => {
  const {
    cols,
    getCellContent
  } = useMockDataGenerator(100);
  return <DataEditor {...defaultProps} rowMarkers="number" getCellContent={getCellContent} columns={cols} rows={100_000} />;
}`,...(s=(l=t.parameters)==null?void 0:l.docs)==null?void 0:s.source}}};const b=["TenMillionCells"];export{t as TenMillionCells,b as __namedExportsOrder,S as default};
