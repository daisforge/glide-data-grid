import{R as e}from"./iframe-CxC5x1kh.js";import{D as i}from"./data-editor-all-D9kgSIwB.js";import{B as m,D as c,u as p,d}from"./utils-C2bV9sNz.js";import{S as u}from"./story-utils-BPSAZ7eA.js";import"./preload-helper-C1FmrZbK.js";import"./image-window-loader-Bw-CgVOr.js";import"./throttle-5slNd8eU.js";import"./marked.esm-B1E3EfGK.js";import"./flatten-Cf_Up5VT.js";import"./scrolling-data-grid-BFl7Sw9A.js";import"./index-D_kXk1yT.js";import"./useResizeDetector-DJ1wInr0.js";const M={title:"Glide-Data-Grid/DataEditor Demos",decorators:[o=>e.createElement(u,null,e.createElement(m,{title:"Scaled view",description:e.createElement(c,null,"The data editor supports being scaled."),scale:"0.5"},e.createElement(o,null)))]},t=()=>{const{cols:o,getCellContent:n,onColumnResize:l}=p(60);return e.createElement(i,{...d,getCellContent:n,columns:o,rowMarkers:"both",rows:500,onColumnResize:l})};var r,a,s;t.parameters={...t.parameters,docs:{...(r=t.parameters)==null?void 0:r.docs,source:{originalSource:`() => {
  const {
    cols,
    getCellContent,
    onColumnResize
  } = useMockDataGenerator(60);
  return <DataEditor {...defaultProps} getCellContent={getCellContent} columns={cols} rowMarkers="both" rows={500} onColumnResize={onColumnResize} />;
}`,...(s=(a=t.parameters)==null?void 0:a.docs)==null?void 0:s.source}}};const b=["ScaledView"];export{t as ScaledView,b as __namedExportsOrder,M as default};
