import {businessDateString} from "../utils/helpers.js";

export function numberBase(type,date=new Date()){
  return String(type||"").trim().toUpperCase().slice(0,32)+"-"+businessDateString(date).slice(2).replaceAll("-","");
}

export function availableNumber(base,numbers){
  const used=new Set(numbers.map(n=>String(n).trim().toUpperCase()));
  if(!used.has(base))return base;
  let seq=2;
  while(used.has(base+"-"+String(seq).padStart(2,"0")))seq++;
  return base+"-"+String(seq).padStart(2,"0");
}
