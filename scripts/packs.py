#!/usr/bin/env python3
"""Baut packs.json: Welche Karten stecken mit welcher Wahrscheinlichkeit in einem Booster?

Aufruf:  python3 scripts/packs.py            (schreibt packs.json im Hauptordner)

Zutaten
- Ziehraten: Tabelle SETS unten, von Hand gepflegt. Quelle ist die Sammlung „Pull rate and card order
  Information“ aus dem Wiki von TTS-PTCG-Pack-Simulator (gezählte Packungen aus Videos, TCGplayer und
  Foren), jeweils die größte Zählung. Alte Sets (vor 2015) sind Schätzungen aus Foren.
- Seltenheit je Karte: TCGdex (ab Karmesin & Purpur), davor TCGPlayer, weil TCGdex alte Seltenheiten
  teils ungenau führt.
- Bild der Packung: Produkt-ID bei TCGPlayer.

Schreibweise der Packungen (Spalte 5)
  Die Plätze stehen in der Reihenfolge der echten Packung, Bildseite nach vorn, erste Karte zuerst (Quelle: „card order“ im
  selben Wiki). Bei Sets, in denen Uncommons hinter der Rare liegen (bis Schwert & Schild), sind sie wie beim üblichen
  Umstecken nach vorn gelegt, damit die Rare zuletzt kommt. Beim 30-Jahre-Set liegt das Pikachu immer ganz hinten.
  C4         vier verschiedene Karten der Klasse C (häufig)
  R[UR 15, DR 7.3]   Platz mit Quoten: UR in 1 von 15, DR in 1 von 7,3 Packungen, sonst R
  H *        so viel, dass Holo und alles Bessere zusammen 1/3 ergeben (Schwert & Schild: 40 %)
  ~          Reverse Holo einer Karte aus C, U, R oder H;  ~p Poké-Ball-, ~m Meisterball-, ~t Typ-Muster
  FAT 80.1 bei Cosmic Eclipse: im Wiki steht 1/801,15, gemeint ist offensichtlich ein Zehntel davon.
  ^          alle so markierten Plätze teilen sich einen Wurf: höchstens einer davon trifft
Neue Sets der laufenden Serie braucht man nicht einzutragen: Die App rechnet dann mit DEF (Durchschnitt).
"""
import json, os, re, sys, time, urllib.parse, urllib.request
import concurrent.futures as cf

T = 'https://api.tcgdex.net/v2/en/'
TP = 'https://mp-search-api.tcgplayer.com/v1/search/request?q=&isList=false'
HD = {'User-Agent': 'pokemon-binder-data', 'Content-Type': 'application/json'}

SV = 'C4 U3 ~ ^~[HR {} , SIR {}, IR {}] ^R[UR {}, DR {}]'
SVA = 'C4 U3 ~[ACE {}] ^~[HR {}, SIR {}, IR {}] ^R[UR {}, DR {}]'
ME = 'C4 U3 ~ ^~[MHR {}, SIR {}, IR {}] ^R[UR {}, DR {}]'
EX = 'U2 C5 ~ R[{} H *]'
DP = 'U3 C5 ~{} R[{} H *]'
SM = 'U3 C5 ~{} R[{} H *]'
DEF = ME.format(1300, 82, 9, 12, 4.8)

# Set-ID | Name bei TCGPlayer | Produkt-ID der Packung | gezählte Packungen (0 = Schätzung, 1 = gezählt, Zahl unbekannt) | Inhalt | Sonderzuordnung
SETS = [
 ('base1','Base Set',138130,0,'U3 C5 E2 R[H 3]','-:8'),
 ('base2','Jungle',138129,0,'U3 C7 R[H 3]',''),
 ('base3','Fossil',138134,0,'U3 C7 R[H 3]',''),
 ('base4','Base Set 2',138149,0,'E2 U3 C5 R[H 3]',''),
 ('base5','Team Rocket',138135,0,'U3 C7 R[H 3]','H:83'),
 ('gym1','Gym Heroes',138138,0,'U3 E C6 R[H 3]',''),
 ('gym2','Gym Challenge',138139,0,'U3 E C6 R[H 3]',''),
 ('neo1','Neo Genesis',138141,0,'U3 C6 E R[H 3]',''),
 ('neo2','Neo Discovery',138143,0,'C7 U3 R[H 3]',''),
 ('neo3','Neo Revelation',138146,0,'U3 C7 R[SHI 12, H *]','SHI:65-66'),
 ('neo4','Neo Destiny',138147,0,'U3 C7 R[SHI 18, H *]','SHI:106-113'),
 ('lc','Legendary Collection',138150,0,'~ C6 U3 R[H 3]',''),
 ('ecard1','Expedition',138151,0,'U2 C4 C[H 3] ~ R',''),
 ('ecard2','Aquapolis',138152,0,'U2 C4 C[CRY 36, H *] ~ R','CRY:148-150'),
 ('ecard3','Skyridge',138153,0,'U2 C4 C[CRY 12, H *] ~ R','CRY:145-150 U:135'),
 ('ex1','EX Ruby and Sapphire',98558,0,'C4 C[EX 6, H *, E 3] U2 ~ R',''),
 ('ex2','EX Sandstorm',98565,0,'C4 C[EX 6, H *] U2 ~ R',''),
 ('ex3','EX Dragon',0,0,'C4 U2 C[SEC 36, EX 6, H *] ~ R',''),
 ('ex4','EX Team Magma vs Team Aqua',98550,0,EX.format('SEC 108, EX 12,'),''),
 ('ex5','EX Hidden Legends',98595,0,EX.format('EX 12,'),'EX:102'),
 ('ex6','EX FireRed & LeafGreen',98946,0,EX.format('SEC 36, EX 12,'),''),
 ('ex7','EX Team Rocket Returns',98578,0,EX.format('SEC 108, STR 72, EX 12,'),''),
 ('ex8','EX Deoxys',98562,0,EX.format('STR 72, EX 12,'),'STR:108'),
 ('ex9','EX Emerald',98546,0,'U2 C5 ~[~E 3] R[SEC 108, EX 12, H *]',''),
 ('ex10','EX Unseen Forces',98577,0,'U2 C5 ~[exu:UNO 5] R[STR 72, EX 12, H *]','EX:116-117'),
 ('ex11','EX Delta Species',98944,0,EX.format('STR 72, EX 36,'),'STR:114'),
 ('ex12','EX Legend Maker',98557,0,EX.format('SEC 108, STR 72, EX 12,'),''),
 ('ex13','EX Holon Phantoms',98522,0,'U2 C5 ~[~E 3] R[SEC 108, STR 72, EX 36, H *]',''),
 ('ex14','EX Crystal Guardians',98566,0,EX.format('STR 72, EX 12,'),''),
 ('ex15','EX Dragon Frontiers',0,0,EX.format('STR 72, EX 12,'),''),
 ('ex16','EX Power Keepers',0,0,EX.format('STR 36, EX 8,'),''),
 ('dp1','Diamond and Pearl',98525,0,'U3 C4 C[E 4] ~ R[LVX 36, H *]',''),
 ('dp2','Mysterious Treasures',98561,0,DP.format('','SEC 72, LVX 36,'),'SEC:124'),
 ('dp3','Secret Wonders',0,0,DP.format('','LVX 36,'),''),
 ('dp4','Great Encounters',98545,0,DP.format('','LVX 36,'),''),
 ('dp5','Majestic Dawn',98585,0,DP.format('','LVX 36,'),''),
 ('dp6','Legends Awakened',98537,0,DP.format('','LVX 12,'),''),
 ('dp7','Stormfront',0,0,DP.format('[SHI 36]','SEC 36, LVX 12,'),''),
 ('pl1','Platinum',98591,0,DP.format('[SHI 36]','SEC 36, LVX 12,'),''),
 ('pl2','Rising Rivals',98542,0,DP.format('[ROT 18]','SEC 36, LVX 12,'),'ROT:RT1-RT6'),
 ('pl3','Supreme Victors',98574,0,DP.format('[SHI 36]','SEC 36, LVX 9,'),''),
 ('pl4','Arceus',98594,0,DP.format('[SHI 36, ARC 4]','LVX 12,'),'ARC:AR1-AR9'),
 ('hgss1','HeartGold SoulSilver',0,0,'U3 C4 C[E 4] ~[PRM 6] R[SEC 108, SHI 36, LEG 18, H *]','SEC:ONE SHI:123'),
 ('hgss2','Unleashed',98582,0,DP.format('[PRM 7]','SEC 108, LEG 12,'),'SEC:TWO'),
 ('hgss3','Undaunted',98586,0,DP.format('[PRM 7]','SEC 108, LEG 18,'),'SEC:THREE'),
 ('hgss4','Triumphant',98534,0,DP.format('[PRM 7]','SEC 108, LEG 18,'),'SEC:FOUR'),
 ('col1','Call of Legends',0,0,'U3 C5 ~[SHI 18, ~E 9] R[H 3]','R:25'),
 ('bw1','Black and White',0,0,'U3 C4 C[E 2.545] ~ R[SEC 72, FA 36, H *]',''),
 ('bw2','Emerging Powers',0,0,DP.format('','FA 36,'),''),
 ('bw3','Noble Victories',98570,0,DP.format('','FA 18,'),'FA:102'),
 ('bw4','Next Destinies',0,0,DP.format('','SEC 72, FA 36, EX 18,'),''),
 ('bw5','Dark Explorers',0,0,DP.format('','SEC 72, FA 36, EX 18,'),''),
 ('bw6','Dragons Exalted',0,0,DP.format('','SEC 72, FA 36, EX 18,'),''),
 ('dv1','Dragon Vault',0,109,'H3 H[SEC 72]','SEC:21'),
 ('bw7','Boundaries Crossed',98554,0,DP.format('[ACE 18]','SEC 72, FA 36, EX 18,'),''),
 ('bw8','Plasma Storm',98526,0,DP.format('[ACE 18]','SEC 72, FA 36, EX 18,'),'SEC:138'),
 ('bw9','Plasma Freeze',98517,0,DP.format('[ACE 18]','SEC 72, FA 36, EX 18,'),''),
 ('bw10','Plasma Blast',98573,0,DP.format('[ACE 18]','SEC 72, FA 36, EX 18,'),''),
 ('bw11','Legendary Treasures',98581,144,'RCU[RCE 7, RCF 3.8] RCC U2 C4 ~[H 2] R[SEC 72, EX 7]',''),
 ('xy1','XY Base Set',91602,0,'U3 C4 C[E 2] ~ R[FA 36, EX 18, H *]',''),
 ('xy2','XY - Flashfire',91595,0,DP.format('','SEC 72, FA 36, EX 18,'),''),
 ('xy3','XY - Furious Fists',92169,0,DP.format('','SEC 72, FA 36, EX 18,'),''),
 ('xy4','XY - Phantom Forces',94622,0,DP.format('','SEC 72, FA 36, EX 18,'),''),
 ('xy5','XY - Primal Clash',546608,0,DP.format('','SEC 72, FA 18, EX 9,'),''),
 ('dc1','Double Crisis',229226,300,'U2 C3 ~ H[EX 6.5]',''),
 ('xy6','XY - Roaring Skies',129906,1000,DP.format('','SEC 111.1, FA 18.8, EX 9,'),''),
 ('xy7','XY - Ancient Origins',100490,1000,DP.format('','SEC 125, FA 18, EX 9,'),''),
 ('xy8','XY - BREAKthrough',107666,1500,'U3 C5 ^~[BRK 12.5] ^R[SEC 136.6, FA 18.5, EX 11.1, H *]','BRK:12'),
 ('xy9','XY - BREAKpoint',111279,1000,'U3 C5 ^~[BRK 14.28] ^R[SEC 166.6, FA 18.5, EX 11.1, H *]','FA:122 U:108'),
 ('g1','Generations',187238,608,'RCC U2 C2 C[E 1.08] ~ RCU[RCG 36, RCF 15, RCE 6] R[EX2 61, EX 5.2, H 9.5]','EX2:11-12 RCG:RC29'),
 ('xy10','XY - Fates Collide',504699,720,'U3 C5 ^~[BRK 15.3] ^R[SEC 102.8, FA 18, EX 7.6, H *]',''),
 ('xy11','XY - Steam Siege',130013,2516,'U3 C5 ^~[BRK 15] ^R[SEC 102.8, FA 18, EX 15, H *]','FA:114'),
 ('xy12','XY - Evolutions',272648,1712,'U2 U[SEC 7.74] C4 C[E 3] ^~[BRK 20.1] ^R[FA 15, EX 8.3, H 10.1]',''),
 ('sm1','SM Base Set',129385,8100,SM.format('','GLD 121.14, RBW 69.1, FA 23.8, GX 9,'),'>158 -:164-172'),
 ('sm2','SM - Guardians Rising',129889,1,SM.format('','GLD 122.8, RBW 77.33, FA 27.84, GX 9,'),'>161'),
 ('sm3','SM - Burning Shadows',133774,1,SM.format('','GLD 105.8, RBW 62.8, FA 25.44, GX 9.14,'),'>161'),
 ('sm3.5','Shining Legends',155880,1,'U3 C5 ~ H[SEC 109.7, RBW 66.8, FAP 35.7, FAT 85.3, SHI 11.45, GX 8.44]','>999 SEC:78'),
 ('sm4','SM - Crimson Invasion',146996,1,SM.format('','GLD 90, RBW 90, FA 22.5, GX 12,'),'>120'),
 ('sm5','SM - Ultra Prism',155662,1,SM.format('[PRS 11.47]','GLD 128.77, RBW 66.96, FAP 42.92, FAT 50.73, GX 12.49,'),'>167'),
 ('sm6','SM - Forbidden Light',164297,1,SM.format('[PRS 12.64]','GLD 140.44, RBW 74.35, FAP 43.6, FAT 79, GX 13.45,'),'>141'),
 ('sm7','SM - Celestial Storm',170274,1,SM.format('[PRS 18.2]','GLD 133.8, RBW 82.2, FAP 47.7, FAT 59.2, GX 9.67,'),'>178'),
 ('sm7.5','Dragon Majesty',173392,1,'U3 C5 ~[PRS 9.25] H[GLD 129.6, RBW 43.2, FAP 32.4, FAT 26, GX 6.5]','>75'),
 ('sm8','SM - Lost Thunder',175510,1,SM.format('[PRS 8.2]','GLD 98, RBW 75, FAP 32, FAT 80, GX 9.75,'),'>228'),
 ('sm9','SM - Team Up',181699,1,SM.format('[PRS 16.7]','GLD 145, RBW 97, FAP 41.5, FAT 41.5, GX 10.75,'),'>193'),
 ('det1','Detective Pikachu',187239,1,'C3 R[H 2.7]',''),
 ('sm10','SM - Unbroken Bonds',0,1,SM.format('','GLD 111, RBW 72, FAP 32.1, FAT 99.69, GX 10.13,'),'>229'),
 ('sm11','SM - Unified Minds',191883,8496,SM.format('','GLD 111.1, RBW 69.4, FAP 31.3, FAT 85.4, GX 8.2,'),'>250'),
 ('sm115','Hidden Fates',198634,4932,'U3 C5 ~[sma:SVG 112, sma:SVT 76.1, sma:SVX 9.1, sma:SVS 4.5] R[RBW 63, FAP 78.2, FAT 47.7, GX 6.6, H *]','>999'),
 ('sm12','SM - Cosmic Eclipse',199263,1,SM.format('[CHR 9.9]','GLD 112, RBW 66.75, FAP 37.33, FAT 80.1, GX 8.4,'),'>263 CHR:237-248'),
 ('swsh1','SWSH01: Sword & Shield Base Set',206028,6788,SM.format('','GLD 107.5, RBW 81.8, FAP 35, FAT 109, VMX 44.7, V 7,'),'>211'),
 ('swsh2','SWSH02: Rebel Clash',210562,1,SM.format('','GLD 105.2, RBW 66.7, FAP 33, FAT 137, VMX 29.5, V 8,'),'>204'),
 ('swsh3','SWSH03: Darkness Ablaze',216852,1,SM.format('','GLD 114.5, RBW 84, FAP 36.8, FAT 88.4, VMX 26, V 8,'),'>197'),
 ('swsh3.5',"Champion's Path",218789,4549,'U3 C5 ~ H[SEC 240.4, GLD 112.4, RBW 62.8, FAP 26.6, FAT 61.4, VMX 28.1, V 6.35]','>80 SEC:79'),
 ('swsh4','SWSH04: Vivid Voltage',221312,3696,SM.format('[AMZ 18]','GLD 96, RBW 72, FAP 36, FAT 81.6, VMX 22.5, V 7.56,'),'>198'),
 ('swsh4.5','Shining Fates',232636,5146,SM.format('[swsh4.5sv:SVG 98.8, swsh4.5sv:SVX 28, swsh4.5sv:SVV 16, AMZ 17.25, swsh4.5sv:SVS 4.45]','RBW 81.6, FAP 192.6, FAT 31.6, VMX 19.7, V 9,'),'>999'),
 ('swsh5','SWSH05: Battle Styles',229276,21600,SM.format('','AAX 697, AAV 159, GLD 106.5, RBW 91, FAP 55, FAT 71.5, VMX 23, V 8,'),'>178 AAV:146,151,153,155 AAX:168,170 C:34'),
 ('swsh6','SWSH06: Chilling Reign',236257,25674,SM.format('','AAX 611, AAV 132, GLD 106.5, RBW 95.5, FAP 56.5, FAT 78, VMX 24, V 8,'),'>222 AAV:164,166,168,170,172,174,177,179,183,185 AAX:201,203,205 H:64'),
 ('swsh7','SWSH07: Evolving Skies',244337,26816,SM.format('','AAX 289, AAV 94.5, GLD 106, RBW2 710, RBW 113, FAP 50, FAT 162, VMX 16, V 11,'),'>226 AAV:167,175,180,182,184,186,189,192,194,196,198 AAX:205,209,212,215,218,220 RBW2:204,208,211,214'),
 ('cel25','Celebrations',248577,9163,'H2 H[cel25cc:CC5 18.25, cel25cc:CC4 15.3, cel25cc:CC3 64, cel25cc:CC2 9.3, cel25cc:CC1 6.25] H[GLD 147, FAT 24.5, VMX 13, PIK 9, V 4]','>25 PIK:005'),
 ('swsh8','SWSH08: Fusion Strike',247646,12405,SM.format('','AAX 271, AAV 131, GLD 124, RBW 125, FAP 61, FAT 70, VMX 29, V 8,'),'>280 AAV:245,251,252,255,257 AAX:266,269,270,271'),
 ('swsh9','SWSH09: Brilliant Stars',256124,8934,SM.format('[swsh9tg:TGG 221.5, swsh9tg:TGX 92, swsh9tg:TGV 112.8, swsh9tg:TGH 17.5]','AAV 144, GLD 133.3, RBW 68.2, FA 28.45, VMX 82, VST 58.4, V 7,'),'>181 AAV:154,156,162,166'),
 ('swsh10','SWSH10: Astral Radiance',265521,15581,SM.format('[swsh10tg:TGG 136, swsh10tg:TGX 78.4, swsh10tg:TGV 55.6, swsh10tg:TGH 11.9, RAD 21]','AAV 147, GLD 115.4, RBW 77.5, FA 30.2, VMX 169.3, VST 38, V 8,'),'>208 AAV:161,163,167,172,175,177'),
 ('swsh10.5','Pokemon GO',274421,3736,'U3 C5 ~[DIT 30.27, RAD2 101, RAD 24.4] H[AAV 128.8, GLD 88.9, RBW 46.1, FAP 25.24, FAT 233.5, VMX 55, VST 30.8, V 6.24]','>86 AAV:072,074 DIT:053 RAD2:011'),
 ('swsh11','SWSH11: Lost Origin',277325,36229,SM.format('[swsh11tg:TGG 122.3, swsh11tg:TGX 56, swsh11tg:TGV 73.23, swsh11tg:TGH 11.88, RAD 20.1]','AAV 251.6, GLD 118.4, RBW 71.45, FA 29.2, VMX 158.5, VST 25.1, V 8.5,'),'>212 AAV:177,180,184,186'),
 ('swsh12','SWSH12: Silver Tempest',283388,17930,SM.format('[swsh12tg:TGG 114.6, swsh12tg:TGS 75.5, swsh12tg:TGX 146.66, swsh12tg:TGV 83.2, swsh12tg:TGH 12.1, RAD 21.6]','AAV 160.7, GLD 101.1, RBW 83, FAP 39, FAT 105, VMX 142, VST 33.1, V 8.43,'),'>210 AAV:177,181,184,186'),
 ('swsh12.5','SWSH: Crown Zenith',453466,14120,'U3 C5 ~[swsh12.5gg:GGG 122.78, swsh12.5gg:GGS 34, swsh12.5gg:GGX 101, swsh12.5gg:GGT 34, swsh12.5gg:GGV 32.1, swsh12.5gg:GGH 4.62, RAD 25.1] R[SEC 109.4, GLD 42.15, FAT 63.4, VMX 39.88, VST 26.66, V 8.32, H 5.94]','>1 SEC:160 GLD:152-159'),
 ('sv01','',476451,22019,SV.format(53.5,30.8,13,15,7.35),''),
 ('sv02','',493976,24456,'C4 U3 ~ ^~[HR 52.84, SIR 31.2, IR 13.39] ^R[URP 23.15, URT 43.44, DR 7.365]',''),
 ('sv03','',501256,16779,'C4 U3 ~ ^~[HR 51.37, SIR 32.12, IR 13.15] ^R[URP 22.68, URT 47.45, DR 7.42]',''),
 ('sv03.5','',504467,5302,'C4 U3 ~ ^~[HR 46.27, SIR 31.73, IR 12.57] ^R[URP 20.8, URT 95.68, DR 7.2] | 4500 C4 U3 GP1x3 | 4500 C4 U3 GP2x3 | 4500 C4 U3 GP3x3','GP1:166,167,198 GP2:168,169,199 GP3:170,171,200'),
 ('sv04','',512822,15946,'C4 U3 ~ ^~[HR 79, SIR 47.9, IR 12.92] ^R[URP 23.9, URT 38.5, DR 6.46]',''),
 ('sv04.5','',528038,4196,'C4 U3 ~[SUR 12.91, SR 3.97] ^~[HR 72.15, SIR 53.2, IR 13.14] ^R[UR 14, DR 6.7]',''),
 ('sv05','',532841,11751,'C4 U3 ~[ACE 19.62] ^~[HR 138.9, SIR 81.83, IR 13.14] ^R[URP 21.31, URT 52.83, DR 5.945]',''),
 ('sv06','',543843,17852,SVA.format(19.53,137.95,78.78,12.79,14.95,5.87),''),
 ('sv06.5','',0,4756,'C4 U3 ~[ACE 21] ^~[HR 148.6, SIR 73.1, IR 12.58] ^R[URP 25.43, URT 33.25, DR 5.66]',''),
 ('sv07','',557331,11088,SVA.format(20.58,139.65,90.29,12.96,14.72,5.92),''),
 ('sv08','',565604,21076,SVA.format(20.12,161.62,81.37,13.04,14.99,5.89),''),
 ('sv08.5','',593294,8329,'C4 U3 ~[ACE 20.52, ~p 3.02] ^~[HR 161.04, SIR 78.1, ~m 19.84] ^R[UR 14.47, DR 6.01] | 4000 GP1x9 ~GP2','GP1:144,146,149,150,153,155,156,161,167 GP2:074'),
 ('sv09','',610935,16885,SV.format(136.8,84.5,11.6,15.12,4.88),''),
 ('sv10','',624683,18816,SV.format(144.07,86.7,11.64,15.2,4.96),''),
 ('sv10.5b','',630434,6113,'C4 U3 ~[~m 21.3, ~p 3.13] ^~[BWR 1222.6, SIR 78.6, IR 6] ^R[UR 15.35, DR 4.65]',''),
 ('sv10.5w','',630699,6113,'C4 U3 ~[~m 21.3, ~p 3.13] ^~[BWR 1222.6, SIR 78.6, IR 6] ^R[UR 15.35, DR 4.65]',''),
 ('me01','',644352,16844,ME.format(935.77,84,8.99,12.2,4.82),''),
 ('me02','',654144,16502,ME.format(1269,80.8,8.92,12.06,4.75),''),
 ('me02.5','',672434,19214,'C4 U3 ^~t[MHR 1022.02, SIR 86.22, IR 8.82] ~p ^R[MAR 33.86, UR 18.57, DR 5.05] | 2401 MARx3 SIRx7',''),
 ('me03','',672398,7885,ME.format(1971.25,78.06,8.81,11.5,4.78),''),
 ('me04','',684446,17933,ME.format(1236.76,85.05,9.08,11.82,4.86),''),
 ('me05','',692944,13075,ME.format(1089.5,79.24,9,12.2,4.76),''),
 ('30th','',696613,17686,'C2 C[30th-c:CCL 9.76, IR 5.11] R[RGB 6700, FUT 98.3, SIR 18.95, DR 4.25] PIK',''),
 ('me06','',712099,1836,ME.format(1185,85,10,12.5,5),''),
]
# Untersets: Name bei TCGPlayer und Einteilung
SUBS = {
 'bw11': 'Legendary Treasures: Radiant Collection', 'g1': 'Generations: Radiant Collection',
 'sma': 'Hidden Fates: Shiny Vault', 'swsh4.5sv': 'Shining Fates: Shiny Vault',
 'swsh9tg': 'SWSH09: Brilliant Stars Trainer Gallery', 'swsh10tg': 'SWSH10: Astral Radiance Trainer Gallery',
 'swsh11tg': 'SWSH11: Lost Origin Trainer Gallery', 'swsh12tg': 'SWSH12: Silver Tempest Trainer Gallery',
 'swsh12.5gg': 'SWSH: Crown Zenith: Galarian Gallery',
}
# Classic Collection von Celebrations: fünf gemessene Häufigkeitsgruppen
CCG = {'CC1': ["Dark Gyarados", 'Claydol', "Rocket's Zapdos", "Team Magma's Groudon", 'Imposter Professor Oak', 'Here Comes Team Rocket'],
       'CC2': ["Rocket's Admin", 'Cleffa', 'Blastoise', 'Pikachu', 'Venusaur'], 'CC3': ['Garchomp'],
       'CC4': ['Donphan', 'Reshiram', 'Luxray', 'Zekrom', 'Gardevoir', 'Mew ex'],
       'CC5': ['Umbreon', 'Charizard', 'Mewtwo', 'Xerneas', 'Rayquaza', 'Magikarp', 'Tapu Lele']}
# Weißer Rand der Packungsbilder in Prozent: links, oben, rechts, unten (einmal ausgemessen)
CROP = {
    'base1': [2.1, 1.7, 3.7, 1.4], 'base2': [2.6, 0.2, 0.3, 0.2], 'ex5': [3.0, 1.4, 3.5, 1.4], 'dp2': [4.0, 1.7, 3.0, 1.1],
    'dp5': [3.0, 1.1, 3.5, 1.1], 'dp6': [8.0, 4.5, 7.5, 5.6], 'pl4': [2.0, 0.9, 1.2, 0.6], 'hgss3': [2.5, 0.8, 3.5, 1.9],
    'bw7': [0.0, 3.2, 0.0, 3.4], 'bw9': [2.0, 0.3, 4.5, 0.3], 'bw11': [3.0, 3.4, 0.0, 3.4], 'xy5': [25.1, 6.8, 25.5, 5.9],
    'dc1': [21.7, 2.7, 24.6, 1.8], 'xy8': [7.5, 0.9, 7.0, 1.5], 'xy9': [4.5, 1.1, 4.0, 1.4], 'xy11': [4.2, 0.0, 3.5, 0.0],
    'sm1': [20.2, 7.1, 18.2, 5.8], 'sm2': [15.9, 6.4, 13.1, 6.4], 'sm3': [2.5, 0.0, 3.6, 0.5], 'sm4': [19.8, 0.2, 21.0, 0.4],
    'sm5': [20.5, 0.7, 20.6, 0.9], 'sm6': [20.1, 0.3, 20.6, 0.4], 'sm7': [25.5, 9.0, 25.2, 8.0], 'sm7.5': [21.2, 1.4, 21.5, 1.3],
    'det1': [1.5, 0.9, 2.2, 0.5], 'sm11': [2.6, 0.0, 2.8, 0.0], 'sm115': [7.9, 3.7, 7.9, 3.7], 'sm12': [1.6, 0.0, 2.0, 0.0],
    'swsh2': [1.0, 0.0, 1.9, 0.0], 'swsh3': [20.8, 1.2, 20.8, 0.9], 'swsh3.5': [23.9, 2.9, 23.5, 2.9], 'cel25': [2.1, 0.1, 3.4, 0.0],
    'swsh9': [1.6, 1.7, 2.0, 1.8], 'swsh10': [1.8, 1.8, 1.8, 2.1], 'swsh10.5': [2.2, 0.0, 2.4, 0.2], 'swsh11': [1.6, 1.7, 1.5, 2.1],
    'swsh12': [1.8, 1.9, 2.0, 1.9], 'sv02': [1.6, 0.0, 1.3, 0.0], 'sv03': [1.4, 0.0, 1.6, 0.0], 'sv10.5b': [1.7, 0.0, 1.7, 0.0],
}
TDR = {'common': 'C', 'uncommon': 'U', 'rare': 'R', 'double rare': 'DR', 'ultra rare': 'UR', 'illustration rare': 'IR',
       'special illustration rare': 'SIR', 'hyper rare': 'HR', 'mega hyper rare': 'MHR', 'mega attack rare': 'MAR',
       'black white rare': 'BWR', 'ace spec rare': 'ACE', 'shiny rare': 'SR', 'shiny ultra rare': 'SUR',
       'futuristic rare': 'FUT', 'rgb rare': 'RGB', 'pikachu rare': 'PIK'}
MERGE = {'FAP': 'FA', 'FAT': 'FA', 'URP': 'UR', 'URT': 'UR', 'TGS': 'TGX', 'GLD': 'SEC', 'RBW': 'SEC', 'FA': 'FAP'}
ENERGY = re.compile(r'^(Basic )?(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) Energy')


def get(u, data=None):
    for i in range(4):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(u, data=data, headers=HD), timeout=40))
        except Exception as e:
            err = e
            time.sleep(1 + i)
    raise RuntimeError(u) from err


def tp_set(name):
    """Alle Einzelkarten eines Sets bei TCGPlayer: [Name, Nummer, Seltenheit]"""
    if not name:
        return []
    out, st, tot, lap = {}, 0, 1, 0
    while len(out) < tot and lap < 6:  # Die Reihenfolge der Seiten schwankt, deshalb so lange blättern, bis alle da sind
        b = {'algorithm': '', 'from': st, 'size': 50, 'filters': {'term': {'productLineName': ['pokemon'], 'productTypeName': ['Cards'], 'setName': [name]}, 'range': {}, 'match': {}},
             'listingSearch': {'context': {'cart': {}}, 'filters': {'term': {}, 'range': {}, 'exclude': {}}}, 'context': {'cart': {}, 'shippingCountry': 'US'}, 'settings': {'useFuzzySearch': False}, 'sort': {}}
        r = get(TP, json.dumps(b).encode())['results'][0]
        tot = r['totalResults']
        for x in r['results']:
            out[x['productId']] = (x['productName'], (x.get('customAttributes') or {}).get('number') or '', x.get('rarityName') or '')
        st += 50
        if st >= tot:
            st, lap = 0, lap + 1
    return [out[k] for k in sorted(out)]


def norm(n):
    n = urllib.parse.unquote(str(n)).split('/')[0].strip().upper()
    return re.sub(r'(?<![0-9])0+(?=[0-9])', '', n)


def classify(sid, name, rar, num, trainer, gold):
    n = name.lower()
    simple = {'Common': 'C', 'Uncommon': 'U', 'Rare': 'R', 'Holo Rare': 'H', 'Prism Rare': 'PRS', 'Rare BREAK': 'BRK', 'Rare Ace': 'ACE',
              'Radiant Rare': 'RAD', 'Amazing Rare': 'AMZ', 'Shiny Holo Rare': 'SHI'}
    if ENERGY.match(name) and rar in ('Common', 'Holo Rare', 'Promo', ''):
        return 'E'
    if sid == 'sma':
        i = int(num[2:])
        return 'SVS' if i <= 45 else 'SVX' if i <= 80 else 'SVT' if i <= 86 else 'SVG'
    if sid == 'swsh4.5sv':
        return 'SVG' if int(num[2:]) > 120 else 'SVX' if 'vmax' in n else 'SVV' if re.search(r' v\b', n) else 'SVS'
    if re.search('tg$', sid) or sid.endswith('gg'):
        p = 'TG' if sid.endswith('tg') else 'GG'
        if rar == 'Secret Rare' or '(secret)' in n:
            return p + 'G'
        return p + ('S' if trainer else 'X' if 'vmax' in n else ('T' if p == 'GG' else 'X') if 'vstar' in n else 'V' if re.search(r' v\b', n) else 'H')
    if num.startswith('RC'):
        return 'RCC' if rar == 'Common' else 'RCF' if 'full art' in n else 'RCE' if rar == 'Ultra Rare' else 'RCU'
    if rar == 'Secret Rare' or rar == 'Rainbow Rare':
        return ('GLD' if int(re.sub(r'\D', '', num) or 0) >= gold else 'RBW') if gold else 'SEC'
    if rar in simple:
        return simple[rar]
    if '(prime)' in n: return 'PRM'
    if 'legend (' in n: return 'LEG'
    if 'lv.x' in n: return 'LVX'
    if re.search(r' star\b', n): return 'STR'
    if 'full art' in n: return 'FAT' if trainer else 'FAP'
    if 'vmax' in n: return 'VMX'
    if 'vstar' in n: return 'VST'
    if re.search(r'\bgx\b', n): return 'GX'
    if re.search(r'\bex\b', n): return 'EX'
    if re.search(r' v\b', n): return 'V'
    return '?' + rar


def parse(txt, wc):
    """Schreibweise der Tabelle in Plätze übersetzen: [Rest, Anzahl, Quoten, gemeinsamer Wurf]"""
    out = []
    for m in re.finditer(r'(\^?)(~?[A-Za-z]*\d*(?:x\d+)?)(?:\[([^\]]*)\])?(?:\s+|$)', txt):
        ex, c, br = m.groups()
        if not c:
            continue
        cnt = 1
        k = re.fullmatch(r'([CUREH])(\d+)|(\w+?)x(\d+)', c)
        if k:
            c, cnt = (k[1], int(k[2])) if k[1] else (k[3], int(k[4]))
        ps, s = [], 0
        for it in (br or '').split(','):
            if not it.strip():
                continue
            a, v = it.split()
            p = wc - s if v == '*' else 1 / float(v)
            assert p >= -1e-9, (txt, it)
            s += p
            ps.append([a.split(':')[-1], round(p, 6)])
        assert s <= 1
        out.append([c, cnt] + ([ps] if ps or ex else []) + ([1] if ex else []))
    assert sum(sum(p for _, p in s[2]) for s in out if len(s) > 3) <= 1
    return out


def squeeze(ids):
    """003 004 005 -> 3-5 (dreistellig bleibt dreistellig)"""
    out, run = [], []
    def flush():
        if run:
            out.append(run[0] if len(run) == 1 else run[0] + '-' + run[-1] if len(run) > 2 else ' '.join(run))
            run.clear()
    for i in ids:
        if not (run and i.isdigit() and run[-1].isdigit() and int(i) == int(run[-1]) + 1 and (len(i) == len(run[-1]) or i[0] != '0')):
            flush()
        run.append(i)
    flush()
    return ' '.join(out)


def main():
    subs = ['exu', '30th-c', 'cel25cc'] + [s for s in SUBS if s not in ('bw11', 'g1')]
    with cf.ThreadPoolExecutor(10) as ex:
        fset = {s: ex.submit(get, T + 'sets/' + urllib.parse.quote(s)) for s in [x[0] for x in SETS] + subs}
        ftp = {n: ex.submit(tp_set, n) for n in {x[1] for x in SETS} | set(SUBS.values()) if n}
        ftr = ex.submit(get, T + 'cards?category=eq:Trainer')
        frar = {r: ex.submit(get, T + 'cards?rarity=eq:' + urllib.parse.quote(r)) for r in get(T + 'rarities') if r.lower() in TDR}
        D = {k: f.result() for k, f in fset.items()}
        P = {k: f.result() for k, f in ftp.items()}
        TR = {c['id'] for c in ftr.result()}
        RAR = {c['id']: TDR[r.lower()] for r, f in frar.items() for c in f.result() or []}
        foil = [s for s in D if re.search(r'^sv(08\.5|10\.5.)$|^me02\.5$', s)]
        FO = {i: j for i, j in ex.map(lambda i: (i, get(T + 'cards/' + i)), [c['id'] for s in foil for c in D[s]['cards']])}
    out, bad = [], 0
    for sid, tpn, img, n, txt, extra in SETS:
        cls, new = {}, sid[:2] in ('sv', 'me', '30')
        gold = next((int(x[1:]) for x in extra.split() if x[0] == '>'), 0)
        parts = [p.strip() for p in txt.split('|')]
        used = {t[1:] if t[0] == '~' else t for t in re.findall(r'~?[A-Za-z]+\d?', re.sub(r'[\w.\-]+:', '', re.sub(r'x\d+|\d+ (?=[A-Z])', ' ', re.sub(r'\b([CUREH])\d', r'\1', txt))))}
        used |= {'C', 'U', 'R', 'H'}
        for s in [sid] + sorted(set(re.findall(r'([\w.\-]+):', txt))):
            tp = {}
            for nm in ([tpn] if s == sid else []) + [SUBS.get(s)]:
                for name, num, rar in P.get(nm, []):
                    k = norm(num)
                    if k and rar not in ('Code Card', '') and (k not in tp or (tp[k][1] == 'Promo') or len(name) < len(tp[k][0]) and '(' in tp[k][0] and rar != 'Promo' and 'Full Art' not in tp[k][0]):
                        tp[k] = (name, rar)
            for c in D[s]['cards']:
                l, i = c['localId'], c['id']
                if s in ('exu', '30th-c'):
                    k = 'UNO' if s == 'exu' else 'CCL'
                elif s == 'cel25cc':
                    k = next(k for k, v in CCG.items() if any(x.lower() in c['name'].lower() for x in v))
                elif new:
                    k = RAR.get(i, '?')
                    if k == 'UR' and 'URP' in used:
                        k = 'URT' if i in TR else 'URP'
                else:
                    if re.fullmatch(r'\d+[ab]', l) and sid != 'ecard2':
                        continue  # Zweitfassungen, die nicht aus Packungen kommen
                    t = tp.get(norm(l))
                    k = classify(s, t[0], t[1], norm(l), i in TR, gold) if t else '?fehlt'
                    if t and k == '?Promo':
                        k = 'E' if ENERGY.match(c['name']) else k
                if s == sid:
                    for x in extra.split():
                        if ':' in x and not x.startswith('GP'):
                            a, b = x.split(':')
                            for r in b.split(','):
                                q = [re.match(r'(\D*)(\d*)', norm(z)).groups() for z in r.split('-')]
                                me = re.match(r'(\D*)(\d*)', norm(l)).groups()
                                if norm(l) == norm(r) or len(q) == 2 and me[0] == q[0][0] and me[1] and int(q[0][1]) <= int(me[1]) <= int(q[1][1]):
                                    k = a
                if k == '-':
                    continue
                if k not in used and MERGE.get(k) in used:
                    k = MERGE[k]
                if k not in used and k != 'E':
                    print('!!', sid, s, l, c['name'], k, tp.get(norm(l)))
                    bad += 1
                    continue
                if k != 'E' or 'E' in used:
                    cls.setdefault(k, []).append((s, l))
        for x in extra.split():
            if x.startswith('GP'):
                a, b = x.split(':')
                cls[a] = [(sid, l) for l in b.split(',')]
        if sid in foil:
            for i in [c['id'] for c in D[sid]['cards']]:
                for v in FO[i].get('variants_detailed') or []:
                    f = v.get('foil')
                    if v['type'] == 'reverse' and f != 'cosmos':
                        k = 'm' if f == 'masterball' else 't' if f == 'energy' or (sid == 'me02.5' and not f and i in TR) else 'p' if f else ''
                        if k and k in used and (sid, FO[i]['localId']) not in cls.get(k, []):
                            cls.setdefault(k, []).append((sid, FO[i]['localId']))
        wc = .4 if sid.startswith('swsh') else 1 / 3
        for u in used:
            if u not in cls and not (u == 'H' and (new or 'H' not in re.sub(r'[A-Z]+H', '', txt))) and not (u in 'CUR' and u not in re.findall(r'[A-Za-z]+', txt)):
                print('??', sid, 'Klasse ohne Karten', u)
                bad += 1
        key = lambda x: (x[0], re.match(r'\D*', x[1])[0], int(re.sub(r'\D', '', x[1]) or 0), x[1])
        c2 = {}
        for k, v in cls.items():
            v.sort(key=key)
            s0 = v[0][0]
            assert all(x[0] == s0 for x in v)
            c2[k] = ('' if s0 == sid else s0 + ':') + squeeze([x[1] for x in v])
        e = {'id': sid, 'n': D[sid]['name'], 'd': D[sid]['releaseDate'], 's': D[sid]['serie']['id'], 'q': n, 'c': c2, 'k': parse(parts[0], wc)}
        if img:
            e['p'] = img
            if sid in CROP:
                e['x'] = CROP[sid]
        if len(parts) > 1:
            e['g'] = [[round(1 / float(p.split()[0]), 7), parse(p.split(None, 1)[1], wc)] for p in parts[1:]]
        out.append(e)
    out.sort(key=lambda e: e['d'])
    if bad:
        sys.exit(f'{bad} Unstimmigkeiten, packs.json nicht geschrieben')
    j = {'v': 1, 'def': {'k': parse(DEF, 1 / 3), 'r': TDR}, 'sets': out}
    p = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'packs.json')
    with open(p, 'w', encoding='utf-8') as f:
        f.write('{"v":1,"def":' + json.dumps(j['def'], separators=(',', ':')) + ',"sets":[\n' + ',\n'.join(json.dumps(e, ensure_ascii=False, separators=(',', ':')) for e in out) + '\n]}\n')
    print(len(out), 'Sets,', os.path.getsize(p), 'Bytes')


if __name__ == '__main__':
    main()
