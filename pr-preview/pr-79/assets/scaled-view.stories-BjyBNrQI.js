import{R as e}from"./iframe-Cn1JpkO0.js";import{D as i}from"./data-editor-all-B5GW9a8u.js";import{B as m,D as c,u as p,d}from"./utils-yxLQcMNP.js";import{S as u}from"./story-utils-7JJt_524.js";import"./preload-helper-C1FmrZbK.js";import"./image-window-loader-BWwKMPLr.js";import"./throttle-Y93GVBSB.js";import"./marked.esm-DDUnEsVj.js";import"./flatten-B2b5Q6HF.js";import"./scrolling-data-grid-UvXNEcO1.js";import"./index-D_kXk1yT.js";import"./useResizeDetector-bwHvuHVh.js";const M={title:"Glide-Data-Grid/DataEditor Demos",decorators:[o=>e.createElement(u,null,e.createElement(m,{title:"Scaled view",description:e.createElement(c,null,"The data editor supports being scaled."),scale:"0.5"},e.createElement(o,null)))]},t=()=>{const{cols:o,getCellContent:n,onColumnResize:l}=p(60);return e.createElement(i,{...d,getCellContent:n,columns:o,rowMarkers:"both",rows:500,onColumnResize:l})};var r,a,s;t.parameters={...t.parameters,docs:{...(r=t.parameters)==null?void 0:r.docs,source:{originalSource:`() => {
  const {
    cols,
    getCellContent,
    onColumnResize
  } = useMockDataGenerator(60);
  return <DataEditor {...defaultProps} getCellContent={getCellContent} columns={cols} rowMarkers="both" rows={500} onColumnResize={onColumnResize} />;
}`,...(s=(a=t.parameters)==null?void 0:a.docs)==null?void 0:s.source}}};const b=["ScaledView"];export{t as ScaledView,b as __namedExportsOrder,M as default};
