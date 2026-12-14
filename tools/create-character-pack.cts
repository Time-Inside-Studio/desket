// @ts-nocheck — CLI for the shared character template.
const {createStaticPack}=require('../dist/runtime/character-pack-template.cjs');
module.exports={createStaticPack};
if(require.main===module)try{const [root,image,characterId,name]=process.argv.slice(2);if(!name)throw Error('用法：bun tools/create-character-pack.cts <新目录> <PNG> <角色ID> <名称>');console.log(JSON.stringify(createStaticPack({root,image,characterId,name}),null,2));}catch(error){console.error(error.message);process.exitCode=1;}
