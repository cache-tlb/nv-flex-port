// Reproduce the release build's three-way partition for equal spatial
// keys. Their order affects the soft mesh means and the BVH leaf order.
// With a target index, only partition the half containing that rank.
export function orderBy(ids,key,begin=0,end=ids.length,rank=-1) {
    const value=i=>key(ids[i]);
    const swap=(i,j)=>{const v=ids[i];ids[i]=ids[j];ids[j]=v;};
    const median=(i,j,k)=>{
        if(value(i)>value(j)) swap(i,j);
        if(value(j)>value(k)) {
            swap(j,k);
            if(value(i)>value(j)) swap(i,j);
        }
    };
    function split(lo,hi) {
        const n=hi-lo,mid=lo+(n>>1),last=hi-1;
        if(n>41) {
            const d=n>>3;
            for(const j of [lo+d,mid,last-d]) median(j-d,j,j+d);
            median(lo+d,mid,last-d);
        } else median(lo,mid,last);

        const pivot=value(mid);
        let a=mid,b=mid+1,left=a,right=b;
        // [a,b) contains all visited keys equal to the pivot.
        for(;;) {
            while(right<hi && value(right)>=pivot) {
                if(value(right)===pivot) swap(b++,right);
                right++;
            }
            while(left>lo && value(left-1)<=pivot) {
                left--;
                if(value(left)===pivot) swap(--a,left);
            }
            if(left===lo && right===hi) return [a,b];
            if(left===lo) {
                if(b!==right) swap(a,b);
                swap(a++,right++);b++;
            } else if(right===hi) {
                swap(--left,--a);
                swap(a,--b);
            } else swap(right++,--left);
        }
    }
    function sort(lo,hi) {
        while(hi-lo>32) {
            const [a,b]=split(lo,hi);
            if(rank<0) sort(lo,a);
            else if(rank<a) {hi=a;continue;}
            else if(rank<b) return;
            lo=b;
        }
        for(let i=lo+1;i<hi;i++) {
            const id=ids[i],v=key(id);
            let j=i;
            while(j>lo && value(j-1)>v) {ids[j]=ids[j-1];j--;}
            ids[j]=id;
        }
    }
    sort(begin,end);
    return ids;
}
