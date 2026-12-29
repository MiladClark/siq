declare module "phe" {
  const evaluator: {
    evaluateCards(cards:string[]):number;
    handRank(score:number):number;
  };
  export default evaluator;
}
