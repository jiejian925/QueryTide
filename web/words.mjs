/*
 * Everyday English that says how to ask, count, compare or show something. None of these words limits what an
 * answer covers. A word belongs here only when an answer that ignores it is still the answer that was asked for,
 * so nouns for things a dataset may lack, such as "passengers" or "refund", must stay out.
 */
export const ordinary = `
a an the this that these those it its they them their there here he she his her him we our us you your i me my mine one ones someone
who whom whose what which when where why how whether if then else than as so such same
is are was were be been being am do does did done doing has have had having can could will would shall should may might must
and or but nor not no yes of in on at by to from for with within without into onto out up down off over under about around across
between among amongst through throughout during until till before after since per via against toward towards along beyond behind
each every all any some both either neither none other others another own several many much more most less least few fewer fewest only just
also too even still ever never already yet again once twice always sometimes usually often frequently frequent typically typical generally
respectively instead otherwise rather quite very really actually exactly approximately roughly nearly almost please thanks
don doesn didn isn wasn weren aren t s re ve ll d
show give list tell find get see look display present provide report describe explain calculate compute determine work figure identify
want need like know help let make made take took taken use used using include including included exclude excluding excluded leave leaving left
consider considering count counted counting ignore ignoring keep keeping restrict limit limited based base basis according respect regard regarding
happen happened occur occurred exist existed appear appeared come came go went gone fall fell
compare compared comparing comparison versus vs relative difference differ differed different distinct unique separate separately individual
change changed changing grow grew grown growth increase increased decrease decreased decline declined rise rose drop dropped trend trends
improve improved worsen worsened evolve evolved gap spread range vary varied variation
average averaged mean median typical total totals totalled totaled sum overall combined altogether amount amounts number numbers quantity
rate rates ratio share shares percent percentage percentages proportion fraction fractions portion part parts point points decimal decimals
  figure figures result results level levels measure measures metric metrics statistic statistics data dataset record recorded records
maximum minimum max min high higher highest low lower lowest large larger largest small smaller smallest big bigger biggest great greater greatest
top bottom best worst long longer longest short shorter shortest fast faster fastest slow slower slowest early earlier earliest late later latest
leading lead led leader rank ranked ranking ranks order ordered sort sorted descending ascending first second third fourth fifth last final next
previous prior preceding consecutive running cumulative
incur incurred start started starting begin began end ended ending finish finished missing unknown blank empty
above below exceed exceeded exceeding equal equals least
split breakdown break broken group grouped grouping category categories kind kinds type types sort
time times period periods date dates day days week weeks month months monthly quarter quarters quarterly year years yearly annual annually daily weekly
decade decades hour hours minute minutes seconds calendar
zero one two three four five six seven eight nine ten eleven twelve dozen half pair couple single multiple double triple
main common popular account accounted belong belonged come contribute contributed represent represented make up correspond
currently current today now recent recently history historical historically entire whole full complete completely together
name names named called code codes id label whole round rounded nearest unit units column columns row rows table chart graph line lines
plot highest combined given while because though although however plus minus times divided multiplied multiply subtract add added
anything everything something nothing anyone everyone thing things
achieve achieved account accrue accumulate accumulated act affect allow answer apply applied arise associate associated assume attributable attribute attributed
begin behave bring brought bear become became carry carried choose chosen come coming concentrate concern concerned connect connected consist consistent
contain contained containing contains continue convert converted correlate correlated correlation cover covered covers create created deal define defined depend describe
detail details detailed due effect end enter entered establish evaluate examine exhibit extend
face facing finding focus follow followed following form generate generated generating get gets getting got gotten given gives giving goes going
handle handled hit hold holding holds impact imply indicate influence interested involve involved involving join joined keep key know known
last lasted lie link linked list listed look looking made making manage managed match matched matching mean meant meet met mention move moved
observe observed obtain obtained pass passed per perform performed performing pick picked place placed play played please
produce produced provided pull put putting questions reach reached realize realise realized recorded refer reflect relate related relation relationship relationships remain remained
report reported require required respond result resulted reveal run ran say saw seen see sees seeing seem select selected selecting set sit sits
    specify specified  stand stay stayed   suffer suffered summarise summarize summary summaries   tend tended think top topped  try turn turned
view visible want wanted went work worked write written yield
able available average best biggest busy busier busiest certain clear combined comparable complete correct current dense direct each easy entire equivalent exact extreme
fair few frequent full general generally good better heavy heavier heaviest ideal important individual initial joint key latter likely less little lesser major majority minority minor middle mostly mutual
near nearby necessary notable obvious ok okay only opposite ordinary outside inside particular past possible present primary proper quick quickly real recent
regularly relative relevant remaining rough same secondary short significant significantly similar simple simply small sole solely specific specifically strong stronger strongest substantial sudden sure
tight tightest typical unusual upper useful usual valid various weak weaker weakest wide wider widest worse
ago ahead afterwards altogether anyway apart apparently around away back basically beforehand briefly broadly chiefly clearly especially essentially eventually everywhere finally firstly forth forward further furthermore
hence here highly immediately initially largely lately likewise mainly moreover namely needed notably originally overall partly perhaps precisely predominantly presumably primarily probably
purely somewhat soon strictly then thereby therefore though thus together throughout totally ultimately whenever wherever whereas whichever whoever
according alongside amid concerning despite except excepting given including inclusive opposed regardless unless unlike upon whether
amongst another bit bunch case cases chance chances chunk collection context dimension element elements example examples extent factor factors fact fully gaps instance instances kinda level list lot lots
magnitude manner maximal minimal moment nature notion occasion occasions option options outcome outcomes output pace pattern patterns peak peaks peaked place places possible odds problem
quantities rank rankings reading readings reference regard scope section sense set sets sort spot step subset summary
sum sums sort tally term terms threshold top totals trending type way ways weighted while width
mph kmh km kilometre kilometres kilometer kilometers mile miles metre metres meter meters dollar dollars usd cent cents feet foot celsius percentile percentiles
quartile quartiles variance deviation standard outlier outliers distribution distributed histogram bucket buckets bin bins timeline series sequence
miss missed misses build built rely ask asked answer believe care catch caught check checked choose collect collected consume develop discover divide done draw drew drawn
encounter encountered ensure equal exceed expand fail fill find finds fit fix fluctuate force form gather guess halve happening happens hear help hope imagine inform intend interpret invest
jump kept last lay lies likely lower manage mark matter matters maintain mind name nearing note notice noticed occupy omit outperform outperformed own owned owns own
pair peaked pertain plan point prefer prepare prevail prior proceed prove proved question raise raised recover recovered reduce reduced reside revert save seek separate settle share
sit spread stack stacked stretch struggle struggled succeed swing takes tells think tie tied touch turns twice understand undergo update uses vary wait waiting walk
accurate additional adjacent alike alone alternative annualized apiece automatic beginning broad brief changes comes consecutively constant continuous customary deep depth differing difficult dominant dominate dominated double duration eligible
enough even evenly excess excessive extra familiar flat frequency fresh gradual hard heavily huge identical impressive inclusive increasing decreasing declining growing rising falling improving
irregular large-scale lengthy light likewise linear long-term short-term mere modest moderate narrow neat numeric obviously odd operational optimal outright parallel percentagewise persistent plain plus poor poorly prominent
rarely rare readily relation respective rolling moving seasonality seasonal severe sharp sharpest sheer slight slightly somewhere stable steady steadily steep steepest strongly successive sustained swift temporary terrible tiny
tough ultimate unchanged uneven uniform unusually vast verified weakly whichever widely
grant granted raced
analyze analyse analysis analyzed breakdowns broke dig drill insight insights visualize visualise overview snapshot dashboard query sql
visual visuals visualization visualizations visualisation visualisations diagram diagrams axis axes trendline
barchart barcharts piechart piecharts linechart linecharts scatterplot scatterplots heatmap heatmaps treemap treemaps
`.trim().split(/\s+/);

/** Numbers written as words, including places in a ranking. */
export const amounts = Object.assign(Object.create(null), {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100, thousand: 1000, million: 1e6,
  half: 0.5, both: 2, once: 1, twice: 2, single: 1, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
});

const looks = "(?:(?:horizontal|vertical|stacked|grouped|clustered|side[- ]by[- ]side|interactive|combination|dual[- ]axis|multi|[23]-?d|100 ?(?:%|percent))[ -])";
const shapes = "(?:bar|column|line|pie|donut|doughnut|area|scatter|bubble|box(?: and whiskers?)?|dot|radar|gauge|funnel|waterfall|combo)";
// "revenue by area, pie chart" names an area, so several shapes count only where a drawing is asked for.
const several = `(?<=(?:^|[.?!])\\s*|\\b(?:an?|as|the|in|me|want|create|draw|make|build|show|show me|generate|plot|using|with) )${looks}*${shapes}(?:(?:, ?${shapes})*,? (?:and|or) (?:an? )?|/)${looks}*${shapes}`;
/**
 * Words that only say how to draw the answer: "a bar chart", "stacked area plot", "as bars". A shape counts only
 * inside such a phrase, because "area", "box" or "bar" alone may name something in the data.
 */
export const drawing = new RegExp(
  `\\b(?:(?:${several}|${looks}*${shapes}|${looks}+)[ -]?(?:charts?|graphs?|plots?|diagrams?)|(?:heat|tree) maps?` +
    `|(?:as|with|in|using) (?:an? )?${looks}+(?:bars?|columns?)|as (?:an? )?${looks}+(?:areas?|lines?)` +
    `|(?:as an? (?:bar|pie|donut|doughnut|scatter)|as (?:bars|pies|donuts|doughnuts))(?= (?:for|of|by|per|with|and|in|from|showing|sorted|ordered|over|please)\\b|\\s*(?:[,.;:?!]|$)))(?![a-z])`,
  "gi",
);
