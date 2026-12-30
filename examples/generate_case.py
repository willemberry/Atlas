"""Create an illustrative 90-day scenario with fictional transport inputs."""
import json
from pathlib import Path
from random import Random

GROUPS=[
    [("Nairobi",0,2,True),("Moshi",18,7,True),("Zanzibar",8,4,False),("Kigali",7,3,False)],
    [("Bangkok",10,4,True),("Hanoi",12,5,False),("Luang Prabang",8,4,False),("Manila",9,4,False),("Siem Reap",10,4,False)],
    [("Almaty",9,4,True),("Bishkek",11,5,False),("Dushanbe",8,4,False),("Samarkand",12,4,True)],
    [("Istanbul",9,4,False),("Budapest",10,4,True),("Vienna",7,3,False),("Lisbon",0,2,True)],
]
WINDOWS=[(0,27),(18,51),(43,73),(65,90)]


def generate():
    rng=Random(90)
    destinations=[]
    edges=[]
    for i,group in enumerate(GROUPS):
        for name,utility,stay,mandatory in group:
            a,b=WINDOWS[i]
            destinations.append(dict(name=name,utility=utility,stay=stay,opens=a,closes=b,mandatory=mandatory))
            for j in (i,i+1):
                if j>=len(GROUPS): continue
                for target,*_ in GROUPS[j]:
                    if target==name or name=="Lisbon" or target=="Nairobi": continue
                    edges.append({"from":name,"to":target,
                                  "time":rng.randint(1,2) if j==i else rng.randint(2,3),
                                  "cost":rng.randint(70,220) if j==i else rng.randint(300,570)})
    return dict(start="Nairobi",end="Lisbon",horizon=90,budget=3000,destinations=destinations,edges=edges)


if __name__=="__main__":
    Path(__file__).with_name("ninety_days.json").write_text(json.dumps(generate(),indent=2)+"\n")
