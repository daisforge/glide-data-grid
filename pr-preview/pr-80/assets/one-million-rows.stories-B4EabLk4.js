import{R as e}from"./iframe-CvnuEsLx.js";import{D as l}from"./data-editor-all-D73mJ3H8.js";import{B as i,D as m,u as p,d as c}from"./utils-CaPsAWKD.js";import{S as u}from"./story-utils-CefHuNI7.js";import"./preload-helper-C1FmrZbK.js";import"./image-window-loader-Djla-N4e.js";import"./throttle-BACw1dsV.js";import"./marked.esm-DXUh9iOq.js";import"./flatten-a41r3Yj-.js";import"./scrolling-data-grid-CxwVQDHp.js";import"./index-D_kXk1yT.js";import"./useResizeDetector-D3RGY6yV.js";const O={title:"Glide-Data-Grid/DataEditor Demos",decorators:[t=>e.createElement(u,null,e.createElement(i,{title:"One Million Rows",description:e.createElement(m,null,"Data grid supports over 1 million rows. Your limit is mostly RAM.")},e.createElement(t,null)))]},r=()=>{const{cols:t,getCellContent:n}=p(6);return e.createElement(l,{...c,getCellContent:n,columns:t,rowHeight:31,rows:1e6,rowMarkers:"number"})};var o,s,a;r.parameters={...r.parameters,docs:{...(o=r.parameters)==null?void 0:o.docs,source:{originalSource:`() => {
  const {
    cols,
    getCellContent
  } = useMockDataGenerator(6);
  return <DataEditor {...defaultProps} getCellContent={getCellContent} columns={cols} rowHeight={31} rows={1_000_000} rowMarkers="number" />;
}`,...(a=(s=r.parameters)==null?void 0:s.docs)==null?void 0:a.source}}};const h=["OneMillionRows"];export{r as OneMillionRows,h as __namedExportsOrder,O as default};
