import{R as e}from"./iframe-CrQEaZ14.js";import{D as n}from"./data-editor-all-DBs18pPp.js";import{B as c,D as m,P as i,u as p,d as f}from"./utils-BO5IDXf-.js";import{S as u}from"./story-utils-KLhfhJZV.js";import"./lodash-ujbpcony.js";import"./preload-helper-C1FmrZbK.js";import"./image-window-loader-BFlgz1dl.js";import"./throttle-C7owWxhU.js";import"./marked.esm-DnzaXgxj.js";import"./flatten-BnM5h7aj.js";import"./scrolling-data-grid-CkdrOR8q.js";import"./index-D_kXk1yT.js";import"./useResizeDetector-Ipz8j0lp.js";const B={title:"Glide-Data-Grid/DataEditor Demos",decorators:[t=>e.createElement(u,null,e.createElement(c,{title:"Scroll Offset",description:e.createElement(m,null,"The ",e.createElement(i,null,"rowGrouping")," prop can be used to group and even fold rows.")},e.createElement(t,null)))]},r=()=>{const{cols:t,getCellContent:l}=p(100);return e.createElement(n,{...f,height:"100%",rowMarkers:"both",scrollOffsetY:400,getCellContent:l,columns:t,rows:1e3})};var o,s,a;r.parameters={...r.parameters,docs:{...(o=r.parameters)==null?void 0:o.docs,source:{originalSource:`() => {
  const {
    cols,
    getCellContent
  } = useMockDataGenerator(100);
  const rows = 1000;
  return <DataEditor {...defaultProps} height="100%" rowMarkers="both" scrollOffsetY={400} getCellContent={getCellContent} columns={cols}
  // verticalBorder={false}
  rows={rows} />;
}`,...(a=(s=r.parameters)==null?void 0:s.docs)==null?void 0:a.source}}};const _=["ScrollOffset"];export{r as ScrollOffset,_ as __namedExportsOrder,B as default};
