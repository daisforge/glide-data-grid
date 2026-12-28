import{R as e}from"./iframe-Cn1JpkO0.js";import{D as i}from"./data-editor-all-B5GW9a8u.js";import{B as m,D as d,u as p,d as c}from"./utils-yxLQcMNP.js";import{S as u}from"./story-utils-7JJt_524.js";import"./preload-helper-C1FmrZbK.js";import"./image-window-loader-BWwKMPLr.js";import"./throttle-Y93GVBSB.js";import"./marked.esm-DDUnEsVj.js";import"./flatten-B2b5Q6HF.js";import"./scrolling-data-grid-UvXNEcO1.js";import"./index-D_kXk1yT.js";import"./useResizeDetector-bwHvuHVh.js";const _={title:"Glide-Data-Grid/DataEditor Demos",decorators:[r=>e.createElement(u,null,e.createElement(m,{title:"Editable Grid",description:e.createElement(d,null,"Data grid supports overlay editors for changing values. There are bespoke editors for numbers, strings, images, booleans, markdown, and uri.")},e.createElement(r,null)))]},t=()=>{const{cols:r,getCellContent:s,setCellValue:n}=p(6,!1);return e.createElement(i,{...c,getCellContent:s,columns:r,rows:20,onCellEdited:n})};var o,a,l;t.parameters={...t.parameters,docs:{...(o=t.parameters)==null?void 0:o.docs,source:{originalSource:`() => {
  const {
    cols,
    getCellContent,
    setCellValue
  } = useMockDataGenerator(6, false);
  return <DataEditor {...defaultProps} getCellContent={getCellContent} columns={cols} rows={20} onCellEdited={setCellValue} />;
}`,...(l=(a=t.parameters)==null?void 0:a.docs)==null?void 0:l.source}}};const v=["SmallEditableGrid"];export{t as SmallEditableGrid,v as __namedExportsOrder,_ as default};
