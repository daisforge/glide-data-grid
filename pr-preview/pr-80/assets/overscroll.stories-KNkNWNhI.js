import{R as e}from"./iframe-CbNE1QAv.js";import{D as i}from"./data-editor-all-C4gpfsd7.js";import{B as u,D as d,P as t,u as v,d as g}from"./utils-KxfVISMv.js";import{S as E}from"./story-utils-BnLacNVZ.js";import"./preload-helper-C1FmrZbK.js";import"./image-window-loader-CHfewgM0.js";import"./throttle-DzL2PD-E.js";import"./marked.esm-DOZMmX6i.js";import"./flatten-C179BqSP.js";import"./scrolling-data-grid-BOicIV0V.js";import"./index-D_kXk1yT.js";import"./useResizeDetector-DGGlKaR8.js";const _={title:"Glide-Data-Grid/DataEditor Demos",decorators:[o=>e.createElement(E,null,e.createElement(u,{title:"Overscroll",description:e.createElement(e.Fragment,null,e.createElement(d,null,"You can allocate extra space at the ends of the grid by setting the"," ",e.createElement(t,null,"overscrollX")," and ",e.createElement(t,null,"overscrollY")," props"))},e.createElement(o,null)))]},r=o=>{const{overscrollX:n,overscrollY:c}=o,{cols:m,getCellContent:p}=v(20);return e.createElement(i,{...g,getCellContent:p,columns:m,overscrollX:n,overscrollY:c,rows:50})};r.argTypes={overscrollX:{control:{type:"range",min:0,max:600}},overscrollY:{control:{type:"range",min:0,max:600}}};r.args={overscrollX:200,overscrollY:200};var l,s,a;r.parameters={...r.parameters,docs:{...(l=r.parameters)==null?void 0:l.docs,source:{originalSource:`p => {
  const {
    overscrollX,
    overscrollY
  } = p;
  const {
    cols,
    getCellContent
  } = useMockDataGenerator(20);
  return <DataEditor {...defaultProps} getCellContent={getCellContent} columns={cols} overscrollX={overscrollX} overscrollY={overscrollY} rows={50} />;
}`,...(a=(s=r.parameters)==null?void 0:s.docs)==null?void 0:a.source}}};const k=["Overscroll"];export{r as Overscroll,k as __namedExportsOrder,_ as default};
