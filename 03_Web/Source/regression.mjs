function dot(a,b){
  let sum=0
  for(let i=0;i<a.length;i++)sum+=a[i]*b[i]
  return sum
}
// 改进 Gram–Schmidt QR，拒绝缺乏独立激励的列，不补正则项。
export function solveQR(x,y){
  const R=x.map(()=>new Float64Array(x.length)),b=[]
  for(let i=0;i<x.length;i++){
    const col=x[i],norm=Math.sqrt(dot(col,col))
    for(let j=0;j<i;j++){
      R[j][i]=dot(x[j],col)
      for(let k=0;k<col.length;k++)col[k]-=R[j][i]*x[j][k]
    }
    R[i][i]=Math.sqrt(dot(col,col))
    if(!Number.isFinite(norm)||R[i][i]===0||norm/R[i][i]>1e6)
      throw RangeError('信号共线或激励不足，无法独立辨识模型参数。请检查速度、SOC、电流变化和采样周期。')
    for(let k=0;k<col.length;k++)col[k]/=R[i][i]
    b[i]=dot(col,y)
  }
  for(let i=b.length-1;i>=0;i--){
    for(let j=i+1;j<b.length;j++)b[i]-=R[i][j]*b[j]
    b[i]/=R[i][i]
  }
  return b
}
