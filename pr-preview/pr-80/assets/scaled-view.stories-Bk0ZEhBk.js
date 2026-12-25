import{R as e}from"./iframe-BOoUwnvj.js";import{D as i}from"./data-editor-all-ZVvXM4ID.js";import{B as m,D as c,u as p,d}from"./utils-CM4UL4WT.js";import{S as u}from"./story-utils-JKFBXi3q.js";import"./preload-helper-C1FmrZbK.js";import"./image-window-loader-DYC_NimN.js";import"./throttle--0JnwOBv.js";import"./marked.esm-LT6_oh9H.js";import"./flatten-B3TaDl7R.js";import"./scrolling-data-grid-Bi32nBlI.js";import"./index-D_kXk1yT.js";import"./useResizeDetector-C8HHR2aX.js";const M={title:"Glide-Data-Grid/DataEditor Demos",decorators:[o=>e.createElement(u,null,e.createElement(m,{title:"Scaled view",description:e.createElement(c,null,"The data editor supports being scaled."),scale:"0.5"},e.createElement(o,null)))]},t=()=>{const{cols:o,getCellContent:n,onColumnResize:l}=p(60);return e.createElement(i,{...d,getCellContent:n,columns:o,rowMarkers:"both",rows:500,onColumnResize:l})};var r,a,s;t.parameters={...t.parameters,docs:{...(r=t.parameters)==null?void 0:r.docs,source:{originalSource:`() => {
  const {
    cols,
    getCellContent,
    onColumnResize
  } = useMockDataGenerator(60);
  return <DataEditor {...defaultProps} getCellContent={getCellContent} columns={cols} rowMarkers="both" rows={500} onColumnResize={onColumnResize} />;
}`,...(s=(a=t.parameters)==null?void 0:a.docs)==null?void 0:s.source}}};const b=["ScaledView"];export{t as ScaledView,b as __namedExportsOrder,M as default};
