// The input of a renderer fixture exactly as recorded: parsing it would turn a float such as 3.0 into the integer 3.
export function recordedInput(text){
  const start=text.indexOf('{',text.indexOf('"input":'));let depth=0,quoted=false;
  for(let index=start;index<text.length;index++){
    const character=text[index];
    if(quoted){if(character==='\\')index++;else if(character==='"')quoted=false;}
    else if(character==='"')quoted=true;
    else if(character==='{'||character==='[')depth++;
    else if((character==='}'||character===']')&&--depth===0)return text.slice(start,index+1);
  }
  throw new Error('The fixture has no complete input.');
}
