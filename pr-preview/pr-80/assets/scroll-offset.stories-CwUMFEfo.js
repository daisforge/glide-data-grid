import{R as e}from"./iframe-rhe-iLWk.js";import{D as n}from"./data-editor-all-CzTNh79n.js";import{B as c,D as m,P as i,u as p,d as f}from"./utils-DGDQZ3aE.js";import{S as u}from"./story-utils-DtEopG4I.js";import"./lodash-CCQXsB6F.js";import"./preload-helper-C1FmrZbK.js";import"./image-window-loader-CTzP9P-Z.js";import"./throttle-C9l9aAgc.js";import"./marked.esm-BSZELXhe.js";import"./flatten-B6DyajuJ.js";import"./scrolling-data-grid-CZk5EKvG.js";import"./index-D_kXk1yT.js";import"./useResizeDetector-BVSr2U-2.js";const B={title:"Glide-Data-Grid/DataEditor Demos",decorators:[t=>e.createElement(u,null,e.createElement(c,{title:"Scroll Offset",description:e.createElement(m,null,"The ",e.createElement(i,null,"rowGrouping")," prop can be used to group and even fold rows.")},e.createElement(t,null)))]},r=()=>{const{cols:t,getCellContent:l}=p(100);return e.createElement(n,{...f,height:"100%",rowMarkers:"both",scrollOffsetY:400,getCellContent:l,columns:t,rows:1e3})};var o,s,a;r.parameters={...r.parameters,docs:{...(o=r.parameters)==null?void 0:o.docs,source:{originalSource:`() => {
  const {
    cols,
    getCellContent
  } = useMockDataGenerator(100);
  const rows = 1000;
  return <DataEditor {...defaultProps} height="100%" rowMarkers="both" scrollOffsetY={400} getCellContent={getCellContent} columns={cols}
  // verticalBorder={false}
  rows={rows} />;
}`,...(a=(s=r.parameters)==null?void 0:s.docs)==null?void 0:a.source}}};const _=["ScrollOffset"];export{r as ScrollOffset,_ as __namedExportsOrder,B as default};
