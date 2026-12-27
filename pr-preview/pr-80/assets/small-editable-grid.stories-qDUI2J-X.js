import{R as e}from"./iframe-rhe-iLWk.js";import{D as i}from"./data-editor-all-CzTNh79n.js";import{B as m,D as d,u as p,d as c}from"./utils-DGDQZ3aE.js";import{S as u}from"./story-utils-DtEopG4I.js";import"./preload-helper-C1FmrZbK.js";import"./image-window-loader-CTzP9P-Z.js";import"./throttle-C9l9aAgc.js";import"./marked.esm-BSZELXhe.js";import"./flatten-B6DyajuJ.js";import"./scrolling-data-grid-CZk5EKvG.js";import"./index-D_kXk1yT.js";import"./useResizeDetector-BVSr2U-2.js";const _={title:"Glide-Data-Grid/DataEditor Demos",decorators:[r=>e.createElement(u,null,e.createElement(m,{title:"Editable Grid",description:e.createElement(d,null,"Data grid supports overlay editors for changing values. There are bespoke editors for numbers, strings, images, booleans, markdown, and uri.")},e.createElement(r,null)))]},t=()=>{const{cols:r,getCellContent:s,setCellValue:n}=p(6,!1);return e.createElement(i,{...c,getCellContent:s,columns:r,rows:20,onCellEdited:n})};var o,a,l;t.parameters={...t.parameters,docs:{...(o=t.parameters)==null?void 0:o.docs,source:{originalSource:`() => {
  const {
    cols,
    getCellContent,
    setCellValue
  } = useMockDataGenerator(6, false);
  return <DataEditor {...defaultProps} getCellContent={getCellContent} columns={cols} rows={20} onCellEdited={setCellValue} />;
}`,...(l=(a=t.parameters)==null?void 0:a.docs)==null?void 0:l.source}}};const v=["SmallEditableGrid"];export{t as SmallEditableGrid,v as __namedExportsOrder,_ as default};
