// @ts-check
/** Synthetic test graph, never included in a game or creator kit.
 * @param {boolean} alternate */
export function visitContract(alternate=false) {
  const place=alternate ? {mapId:'whut',mapRevision:'whut-1',landmarkId:'canteen'} :
    {mapId:'tai-tam-tuk',mapRevision:'5',landmarkId:'pump-hall'};
  const conversation='qa';
  return {
    format:'forzero-story',schemaVersion:2,id:'qa-visit',version:alternate?'2':'1',
    requires:['messages','map','schedule'],contacts:[{id:'tester',name:'QA'}],
    conversations:[{id:conversation,contact:'tester',title:'Visit QA'}],
    schedule:[{id:'meet',time:'17:10',title:'Visit',place:{...place}}],
    chapters:[{id:'visit',entry:'afternoon',nodes:[
      {id:'afternoon',type:'choice',status:'meet',options:[{optionId:'exit',text:'Exit',next:'solo'}],
        notifications:[{id:'invite',conversation,text:'Invite',place:{...place},expiresAfter:600,options:[
          {optionId:'yes',text:'Yes',next:'ride'},{optionId:'no',text:'No',next:'solo',decline:true}]}]},
      {id:'ride',type:'activity',status:'meet',action:'visit',parameters:{...place},
        notifications:[{id:'where',conversation,text:'Location',place:{...place}}],
        branches:[{status:'completed',fact:'landmarkId',equals:place.landmarkId,next:'face'}],fallback:'retry'},
      {id:'retry',type:'choice',presentation:'phone',conversation,text:'Retry',place:{...place},
        options:[{optionId:'retry',text:'Retry',next:'ride'},{optionId:'later',text:'Exit',next:'solo'}]},
      {id:'face',type:'dialogue',presentation:'dialogue',speaker:'QA',text:'Arrived',next:'pick'},
      {id:'pick',type:'choice',presentation:'dialogue',text:'Result',options:[
        {optionId:'a',text:'A',next:'first'},{optionId:'b',text:'B',next:'second'}]},
      {id:'first',type:'end',rewards:[{scope:'chapter',id:'first'}]},
      {id:'second',type:'end',rewards:[{scope:'chapter',id:'second'}]},
      {id:'solo',type:'end'},
    ]}],
  };
}
