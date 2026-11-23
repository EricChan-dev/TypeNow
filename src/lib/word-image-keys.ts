/**
 * CDN 词图清单（**自动生成，别手改**）。
 *
 * 生成方式：`scripts/import-typlingo-images.mts --plan` 探测 typlingo by-text 池、
 * `--apply` 镜像到自家 OSS，再用 `/tmp/verify.mjs` 逐个 HEAD 校验后写出本文件。
 * 数据来源：OSS `typenow-covers` 桶 `words-v2/` 前缀的实际对象
 * （即「CDN 上确实有图」的词，不是「应该有的词」）。
 *
 * 2026-11 换源：从哇学社课件词典（`words/`，10,451 词）换成 typlingo 镜像
 * （`words-v2/`，8,309 词）。少了 2,142 个词——typlingo 那边本来就是随机的，
 * 11 个词返回的是 1.5KB 占位图，镜像时已剔除。
 *
 * 2026-11 补图：换源后教材主干词反而没有图（`dog`/`school`/`day` 全缺），
 * 按生产库语料频次补了 135 个高频词（glm-image 自产 + 上传 `words-v2/`），
 * 清单由 8,309 涨到 8444。
 *
 * 版权：图片是 typlingo 生成并托管的资产，法务结论出来前只做技术接入，不对外宣传。
 */

/** 空格分隔的词表，运行时拆成数组。 */
export const CDN_WORD_KEYS = `
abacus abandon abandoned abdomen aberrant abigail ability abject able abnormal aboard
abolish aboriginal aborigine abroad abrupt abruptly absence absent absolute absolutely
absorb absorbed absorbing abstract abstruse absurd abundant abuse academic academy
accelerate accent accept acceptable acceptance accepted access accessibility
accessible accessory accident accidental accidentally accidents acclaim accommodate
accommodation accompany accomplish accomplishment accord according accordingly
accordion account accountant accumulate accuracy accurate accurately accusation accuse
accustom accustomed ache achievable achieve achievement aching acid acknowledge
acquaint acquaintance acquire acquisition acre acrobatics act action active actively
activities activity actor actress actual actually actuate acupuncture acute ad adam
adamant adapt adaptation adapter add added addict addicted addiction addictive
addition additional additionally address adequate adjective adjust adjustable
adjustment administer administration administrative admirable admiration admire
admission admit admittedly adolescence adolescent adopt adopted adorable adore adorn
adult adulthood adults advance advanced advantage advantages advent adventure
adventurer adventurous adverse adversity advertise advertisement advertising advice
advisable advise advisor advisory advocate aerial aerobic aeroplane aerospace
aesthetic affair affect affection affectionate afflict affluent afford affordable
afloat afraid africa african afternoon afterschool aftershock afterward afterwards
again age aged agency agenda agent ages aggravate aggression aggressive agile aging
ago agony agree agreeable agreed agreement agricultural agriculture ah aha ahead ai
aid aids aim aimless air aircraft airline airplane airport airsick alabama alan alarm
alarmed alarming album alcohol alert alex alfred algae algebra alibi alice alien
alienate aliens alike alive all allegation allegory allergic alleviate alley allied
allocate allow allowance ally alone alongside aloud alphabet alphabetical alright also
alter alternative alternatively although altitude altogether aluminum always amass
amateur amaze amazed amazement amazing amazingly amazon ambassador amber ambiguous
ambition ambitious ambulance america american amid amiri ammunition amongst amount
ample amuse amused amusement amusing amy analogous analyse analysis analyst analytical
analyze anarchy ancestor anchor ancient andrew andrews andy anecdote angel anger angle
angrily angry animal animals animation ankle ann anna annie anniversary announce
announcement annoy annoyed annoying annual annually anonymous another answer answered
answering ant antarctica antelope anthology anthony anthropologist anticipate
anticipation antique ants anxiety anxious anxiously any anybody anymore anyone
anything anytime anyway anywhere apart apartment apollo apologise apologize apology
app apparatus apparent apparently appeal appealing appear appearance appearances
appendicitis appendix appetite applaud applause apple appliance applicant application
apply appoint appointed appointment appreciate appreciation appreciative apprentice
approach appropriate appropriately approval approve approving approximately apron
apsaras apt aquarium ar arab arabic arbitrary archaeological archaeology archery
architect architectural architecture arctic arduous area areas arena argentina
arguable argue argument arise aristocracy aristotle arithmetic arm armchair armed arms
army arouse arrange arrangement array arrest arrival arrive arrow art arthur article
artificial artificially artisan artist artistic artists arts artwork ascend ascertain
ash ashamed asia asian aside ask asked asleep asparagus aspect aspirin assail assemble
assembly assess assessment asset assiduously assign assignment assist assistance
assistant associate associated association assume assuming assumption assure asteroid
asthma astonish astonishing astronaut astronomer astronomical astronomy asylum ate
athens athlete athletic athletics atlantic atmosphere atom atomic atop attach attached
attachment attack attacked attain attainment attempt attempted attend attendance
attendant attends attention attentive attic attitude attorney attract attracted
attraction attractive attracts attribute aubergine audience audio auditory aunt auntie
australia australian austria authentic authenticity author authoritarian authority
auto autobiography automatic automatically automation autonomous autonomy autopilot
autumn availability available avalanche avatar avenue average avert aviary aviation
avoid avoided await awake awaken award aware awareness away awesome awful awkward axe
axis baa babies baby babysit bach bachelor back backboard backflip background backpack
backs backstage backward backwards backyard bacon bacteria bacterium bad badge badger
badly badminton bag baggage baguette bake baker bakery baking balance balanced balcony
bald ball ballad ballet balloon ballot bamboo ban banal banana band bandage bang
bangkok banish bank banker banking bankrupt banned banquet bar barbecue barber bare
barely bargain bark barking barn baroque barrel barren barrier base baseball based
baseline basement basic basin basis basket basketball bass bat batch bath bathroom
bathtub bathwater baton bats battered battery battle battlefield bay bbc bbq beach
beaches beak beam bean bear beard bearing beast beat beaten beautiful beautifully
beauty beaver became beckham becky become becomes becoming bed bedding bedroom bedside
bedtime bee beef beehive beekeeping beep beer bees beet beethoven beetle beg began
begin beginner beginning begun behalf behave behavior behaviour behavioural behold
belgium belief believable believe believed believes bell belly belong belonged
belonging belongings belt ben bench bend beneficial benefit bent bequeath berlin bern
besides best bet betray better betty beverage bewilder bias bicycle bicycles bid big
bigger biggest bike bikes biking bilingual bill billion billy bin bind bingo
biodiversity biography biological biologist biology bird birds birdwatching birth
birthday birthmark biscuit bit bite bits bitten bitter bitterly bizarre black
blackboard blackout blade blake blame blamed blaming blandishment blank blanket blast
blaze bleak bled bleed bleeding blend blender blessing blew blind blink bliss blister
blizzard block blocks bloemfontein blog blogger blond blonde blood bloom blooming
blossom blouse blow blown blue blueberry blueprint bluetooth blunt blur blurred board
boarder boarding boast boat boateng boating bob bodies body boil boiling bold boldly
bolt bomb bond bone bonfire bono bonus boo book bookcase booking bookish booklet
bookmark books bookshelf bookstore bookworm boom boost boot booth boots border
borderline bored boredom boring born borrow boss boston botanical botany both bother
bothered bottle bottled bottom bottomless bought bounce bound boundary bourke bow bowl
bowling bowls box boxing boy boycott boyfriend boyhood boys brain brainstorm branch
brand brasilia brass brave bravely bravery brazil bread break breakdown breakfast
breaks breakthrough breast breath breathe breathed breathing breathtaking breed
breeding breeze bribe brick bride bridegroom bridge bridgehead brief briefly brigade
bright brighten brightly brightness brilliant bring brings brink britain british broad
broadband broadcast broaden broadly broccoli brochure broke broken broker bronze
brooklyn broom broth brother brought brown browns browse bruise brunch brush brushwork
brutal bubble bucket bud budding budget buffet bug build builder building buildings
built bulb bulgaria bull bullet bulletin bullfighting bully bullying bump bun bunch
bund bunny burden bureaucracy bureaucratic burger burn burned burning burnt burst bury
bus buses bush busier business businesses businessman businesswoman busy butcher
butter butterfly button buy buyer buzz byzantine cab cabbage cabin cabinet cable
cactus cafe cafeteria caffeine cage cages cairo cake calcium calculate calculation
calculator calendar california call called calligrapher calligraphy calling calm
calmly calorie cambridge came camel camera cameras camp campaign campfire camping
campsite campus canada canadian canal canberra cancel cancer candidate candies candle
candy cannon cannot canteen canvas canyon cap capability capable capacity cape capital
capitalized capsule captain caption capture car carbohydrate carbon card cardboard
care cared career carefully careless carelessly carelessness cargo caribbean caring
carl carla carol carpet carriage carried carrier carries carrot carrots carry carrying
cars carsick cart carton cartoon cartoonist cartoons carve carving cascade case cases
casey cash cashier cast castle casual cat catalog catalogue catastrophe catastrophic
catch catching category cater caterpillar cathedral catherine cathy cats cattle
catwalk caught cause causes causeway caution cautious cautiously cave cavern caves
cctv cd ce cease ceiling celebrate celebrated celebrating celebration celebrity celery
cell cellar cellphone cells celsius cement cemetery census cent center centimetre
central centre century ceramic cereal ceremonial ceremony certain certainly certainty
certificate certification certify chain chair chairman chairwoman chalk challenge
challenged challenges challenging chamber chameleon chameleons champagne champion
championship chance change changed changes channel chaos chap chapter character
characteristic characterize characters charge charger charitable charity charlie charm
charming chart chase chat chatting cheap cheaper cheaply cheat check checked checklist
checkout cheek cheep cheer cheerful cheers cheese cheeseburger cheesecake cheetah chef
chemical chemicals chemist chemistry cheque cherish cherry chess chessboard chest chew
chicago chicanery chick chicken chickens chief child childhood children chili chill
chilli chimney chimpanzee chin china chinatown chinese chip chips chirp chocolate
choice choices choke choose chop chopstick chopsticks chore chorus chose chosen chris
christian christmas chrysanthemum chum chunk church cigar cigarette cinderella cindy
cinema cinnamon circle circles circuit circular circulate circumstance circumstances
circus cite cities citizen city civic civil civilian civilisation civilization
civilized claim clam clamp clap clara clarify clarity clash class classic classical
classification classify classmates classroom clause clay clean cleaned cleaner
cleaning clear clearly clerk clever cleverly click client cliff climate climax climb
climbed climber climbs cling clinic clinical clip clock close closed closely closer
closet closing cloth clothes clothing cloud clouds cloudy clover clown clownfish club
clue clump clumsy cluster clutch clutter coach coal coarse coast coastal coaster
coastline coat coats cocaine coco cocoa coconut cocoon code coexist coffee cognition
cognitive coherent coin coincidence coincidental coke cola cold coldness colds colin
collaborate collaboration collapse collar colleague collect collection collective
college collide colman colombia colonial color colored colorful coloring colour
coloured colourful colouring colours columbus column comb combat combination combine
come comeback comedy comes comet comfort comfortable comfortably comforting comic
coming comma command commander commemorate commence comment commentary commerce
commercial commercialization commercialize commission commit commitment committed
committee commodity common commonly commonplace communicate communication
communications communist community commute compact companion companionship company
comparable comparative compare comparing comparison compartment compass compassion
compatible compensate compete competence competent competition competitive competitor
competitors compile complain complained complaint complete completed completely
completion complex complexity complicate complicated compliment component compose
composed composer composition compost compound comprehend comprehension comprehensive
comprise compromise compulsory compute computer comrade con conceal conceive
concentrate concentrated concentration concept concern concerned concerning concert
concise conclude conclusion concoct concrete condemn condense condition conditions
conduct conductor confederate conference confess confidence confident confidential
confidently confine confirm confirmation confirmed confiscate conflict confront
confucius confuse confused confusing confusion congestion congo congratulate
congratulation congratulations congress connect connected connection conner conquer
conscience conscientious conscious consciousness consecrate consecutive consensus
consent consequence consequent consequently conservation conservative conserve
consider considerable considerate consideration considered considering consist
consistent consistently console conspire constant constantly constellation constitute
construct construction constructive consult consultant consultation consume consumer
consumption contact contain container contaminate contamination contemporary contempt
content contented contention contents contest contestant context continent continue
continued continuous continuously contract contractor contradict contradictory
contrary contrast contrastive contribute contribution contributions contributor
control controlled controversial controversy convenience convenient convention
conventional conversation conversations conversion convert convey convict convicted
conviction convince convinced convincing cook cookbook cooker cookie cooking cool
cooler coolest cooperate cooperation cooperative coordinate cope copenhagen copied
copies copper copy copying copyright coral core corn corner corporate corporation
correct correction correctly correlate correspond correspondence correspondent
corridor corrupt corruption cosmetic cosmetics cosmic cosmology cosmopolitan cost
costly costume cottage cotton couch cough coughing council counsel counsellor count
counter counteract counterpart countless countries country countryside county couple
couplet courage courageous course courses court courtyard cousin cover coverage
covered covering covers cow coward cowboy cows cozy cpr crab crack cradle craft
craftsman craftsmanship cram crane crash crater craven crawl crayon crazy cream creamy
create created creating creation creations creative creatively creativity creature
credit creditor credulous creep crew cried crime crimes criminal criminals crimson
crises crisis crisp crispy criteria criterion critic critical criticise criticism
criticize crocodile crocodiles crooked crop crops cross crossing crossroads crosstalk
crosswalk crossword crouch crowd crowded crown crowning crucial crude cruel cruelty
cruise crunch crush crust cry crying cuba cube cubic cucumber cue cuisine culpable
cultivate cultural culture cup cupboard cupcake curb cure curie curiosity curious curl
curly currency current currently curriculum curry curse curtain curve curved cushion
custom customer customize customs cut cute cutlery cuts cutting cv cyberbullying
cybercrime cycle cycling cyclist cyclone cylinder dad daddy daffodil dagger daily
dairy daisy dam damage damp dan dance danced dancer dancers dancing dandy danger
dangerous daniel danny dare daring dark darkness darling darren dashboard data
database date daughter daunting dave david davis dawn day daydreaming daylight days
daytime dazzling dead deadline deadly deaf deal dealt dean dear death debate debbie
debit debt debtor decade decay deceive decent decide decided decision decisions
decisive deck declaration declare decline decode decompose decorate decoration
decrease dedicate dedication deduce deduction deed deem deep deepen deeply deer defeat
defect defence defend defendant defense defensive deficit define definite definitely
definition deforestation defy degree delay delegate delegation delete deliberate
deliberately delicate delicious delight delighted delightful deliver delivery della
delve demand demanding democracy democratic demonstrate demonstration denial denmark
denouement dense density dentist deny depart department departure depend dependence
dependent depending depends depict deposit deposition depress depression deprive depth
deputy derive descend descent describe describing description descriptive desert
deserted desertification deserve design designed designer designing designs desirable
desire desk deskmate desktop desolate despair desperate despise despite despot dessert
destination destiny destroy destruction destructive detail detailed details detect
detection detective detector deteriorate determination determine determined detour
detox detract develop developed developer developing development develops deviation
device devise devote devoted devotion dew diabetes diagnose diagnosis diagram dial
dialogue diameter diamond diana diary dictation dictionary die died dies diet dietary
differ difference different differentiate differently difficult difficulty dig digest
digestion digit digital digitalisation digitise dignity dilapidated dilemma diligence
diligent dim dimension diminish dine diner dining dinner dinosaur dinosaurs dioxide
dip diploma diplomacy dire direct direction directly director directory dirt dirty
disability disable disabled disadvantage disadvantages disagree disagreement disappear
disappearance disappeared disappoint disappointed disappointing disappointment
disapproval disarm disaster disasters disbelief disc discard discern discharge
discipline disciplined discount discourage discouraged discourse discover discovered
discoveries discovery discredit discreetly discriminate discrimination discuss
discussion disease disembark disgrace disguise disgust disgusted disgusting dish
disheartened dishes dishonest dishwasher disillusion disillusionment disinfect dislike
dismantle dismay dismiss disneyland disorder dispel displace display disposable
disposal dispose disposition dispute disqualify disrupt dissolve distance distances
distant distill distinct distinction distinctive distinguish distort distract
distracted distracting distraction distress distribute distribution distributor
district disturb disturbing dive diverge diverse diversion diversity divert divide
dividend diving division divorce dizzy dock doctor doctors document documentary dodo
dog dogs doll dollar dolphin domain domestic dominant dominate domineering dominion
donate donated donation donkey donna donut doom door doorbell doorway dora dorm
dormitory dorothy dose dot double doubt doubted dough dove down downfall download
downloading downstairs downtown downtrodden downward dozen dr draft drag dragon
dragonfly dragons drain drainage drama dramatic dramatically dramatist drank draw
drawback drawer drawing drawings drawn dread dream dreamed dreamer dreamland dress
dressed dressing dressmaker drew drier drift drill drilling drink drinker drinking
drinks drip dripping drive driven driver driving drizzle drone drop dropped droppings
drops drought drove drown drug drugstore drum drunk dry dub dubious duck duckling
ducks due dug dull dump dumpling duration dust dusty dutch duties duty dvd dwarf dwell
dye dying dynamic dynasty each eager eagerly eagerness eagle ear earlier earliest
early earn earnest earnings earphones earring ears earth earthquake earthworm ease
easier easily east easter eastern easy eat eaten eating eccentric echo ecology
economic economical economically economics economist economy ecosystem eddy edge
edible edifice edinburgh edison edit edition editor edmonton educate education
educational educator edward eerie effect effective effectively effectiveness
efficiency efficient efficiently effort effortlessly efforts egg eggplant eggs ego
egret egypt egyptian eh eight eighteen eighties eighty either elaborate elapse elastic
elbow elder elderly elect election elective electric electrical electricity electronic
elegance elegant element elementary elephant elevator eleven eliminate eloquence elsa
else elsewhere elusive email embarrass embarrassed embarrassing embarrassment embassy
embedded embrace embroidery emerge emergency emigrate emilia emily eminent emission
emit emma emoji emotion emotional emotive empathy emperor emphasis emphasise emphasize
empire employ employee employer employment empress empty enable enact enclose
enclosure encounter encourage encouraged encouragement encouraging encyclopaedia end
endanger endangered endeavor ended ending endless endow endurance endure enemy
energetic energy enforce engage engaged engagement engaging engine engineer
engineering england english enhance enjoy enjoyable enjoyment enlarge enlighten
enormity enormous enormously enough enrich enroll ensue ensure entail enter entering
enterprise enterprising entertain entertaining entertainment enthusiasm enthusiastic
entice entire entitle entrance entrepreneur entrepreneurial entry envelop envelope
environment environmental environmentally envision envoy envy epic epidemic
epidemiology episode epithet equal equality equally equate equator equilibrium equip
equipment equivalent er era erase eraser erect erhu eric erode erosion error erupt
eruption escalator escape especially espionage essay essence essential essentially
establish established establishment estate estimate estimation etc eternal ethan
ethical ethnic etiquette euro europe european evacuate evade evaluate evaluation evans
eve even evening event eventual eventually ever everest every everybody everyday
everyone everything everywhere evidence evident evil evolution evolve exact exactly
exaggerate exaggerated exaggeration exam examination examine examiner example examples
excavate exceed excellence excellent exception exceptional exceptionally excerpt
excessive exchange excite excited excitedly excitement exciting exclaim exclude
exclusion exclusive exclusively excursion excuse execute execution executive exempt
exercise exert exhaust exhausted exhaustion exhibit exhibition exhilarating exile
exist existence existing exit exotic expand expansion expect expectancy expectant
expectation expected expecting expedition expenditure expense expensive experience
experienced experiences experiment experimental expert expertise experts explain
explained explanation explicit explode exploit exploitation exploration explore
explosion explosive expo export expose exposed exposure express expression expressive
exquisite extend extension extensive extensively extent exterior external extinct
extinction extinguisher extol extra extract extraordinary extraterrestrial extravagant
extreme extremely eye eyesight eyewitness fable fabric face faced facial facilitate
facilitator facility fact factor factories factory facts factual faculty fade fail
failed fails failure faint faintly fair fairest fairly fairness fairy faith faithful
faithfully fake fall fallen falling falls false falter fame familiar familiarity
family famine famous fan fancy fantastic fantasy far faraway fare farewell farm farmer
farmers farming farmland farms farther farthest fascinate fascinated fascinating
fascination fashion fashionable fast fasten faster fastest fatal fate father fathom
fatuous faucet fault faulty favor favorable favorite favour favourable favoured
favourite fax fear fearless feasible feast feather feathers feature fed federal
federation fee feed feedback feeding feel feeling feelings feels feet felicity fell
fellow felt female fence ferment ferry fertile fertilizer fervently festival festivals
festive fetch fete fever few fewer fiber fibre fiction fictional fiddle field fierce
fiercely fifteen fifty fight fighter fighting fights figure figures file fill filled
filling film filmed filming films fin final finalize finally finance financial
financially finch find finding fine finely finger fingerprint fingertip finish
finished finishing finland finnish fire firecracker firefighter firefighting fireman
fireplace fires firewood firework fireworks firm firmly first firstly fish fisherman
fishing fist fit fitness fitted five fix fixed fixes fixture flag flagship flake flame
flap flash flashlight flat flavor flavour flaw flea flee fleet fleeting flew
flexibility flexible flies flight flights flip float floated floating flock flood
flooded flooding floods floor floral florence florida flour flourish flow flowerpot
flowers flown flows flu fluctuation fluency fluent fluently fluid flush flute fly
flying foam focus focused fog foggy fold folded folder folding folk follow followed
following follows fond food foods fool foolish foot football footprint footstep
footwear forbid forbidden force forced ford forecast forecasted forehead foreign
foresee foresight forest forests forever forgave forge forget forgetful forgets
forgive forgiven forgiveness forgot forgotten fork form formal formally format former
formidable forms formula forth fortify fortnight fortunate fortunately fortune forty
forum forward fossil foster fought found foundation founded founder founding fountain
four fourteen fox fraction fragile fragment fragrant frame framework fran france frank
fraud freckle fred free freedom freely freestyle freeze freezer freezing french
frenchman frequency frequent frequently fresh freshen freshly freshman freshness
freshwater friction friday fridge fried friend friendly friends friendship fries
frighten frightened frightening frightful frog frogs front frontier frost frosty froth
frown froze frozen fruit fruitful frustrate frustrated frustrating frustration fry
frying fu fuel fulfill fulfillment fulfilment full fully fumble fun function fund
fundamental fundraising funeral fungal fungi fungus funny fur furnish furnished
furniture furry further furthermore fuse fusion futile future gagarin gain gala galaxy
gallery gallon gallop gamble game games gaming gang gap garage garbage garden gardener
gardening gardens garlic garment gas gasoline gasp gate gatekeeper gateway gather
gathered gathering gave gaze gazelle gear gem gender gene general generalize generally
generate generation generosity generous genes genetic genial genius genome gentle
gentleman gentlemen gentleness gently genuine geographic geographical geography
geologist geology geometric geometry germ german germany gesticulate gesture get
getaway gets getting ghana ghost giant gift gifted gigantic ginger giraffe giraffes
girl girlfriend give given gives giving glacier glad glance glare glasgow glass
glasses glimpse global globally globe gloomy glorious glory glove gloves glow glowing
glue go goal goalkeeper goat god goddess goes going gold golden goldfish golf gone
good goodness goods goodwill goose gorgeous gorilla gossip got gothic govern
government gps grab grace graceful gracious grade gradual gradually graduate
graduation grain gram grammatical grand grandchild grandchildren granddaughter
granddaughters grandma grandpa grandparent grandparents grandson grandsons granny
grant grape grapefruit graph graphic grapple grasp grassland grateful gratify
gratitude grave gravitational gravity gravy gray graze great greater greatly greatness
greece greedy greek green greener greenhouse greet greeted greeting grew grey grid
grief grievance grieve grill grin grind grip groan grocer groceries grocery ground
groundhog groundwater group grove grow growing grown growth grudge guarantee guard
guardian guess guest guidance guide guidebook guideline guilty guitar gulf gum gun
gunfire gunpowder guy guys guzheng gym gymnasium gymnast gymnastics ha habit habitable
habitat habits hail hainan hair haircut hairstyle hairy half halfway hall halla
halloween hallway halt ham hamburg hamburger hamlet hammer hamper hamster hand handbag
handful handkerchief handle handmade hands handshake handsome handwriting handwritten
handy handyman hang hanging hannah happen happened happening happens happily happiness
happy harbin harbor harbour hard harden harder hardly hardship hardware hardworking
hare harm harmful harmless harmonious harmony harness harp harry harsh harvest
harvesting haste hat hatch hate hates hatred hats haul haunt hawaii hawk hay hazard
hazardous head headache heading headline headmaster headphone headphones headquarters
heads headset headstone heal health healthcare healthier healthily healthy heap hear
heard hearing heart heartbeat heartbreaking heartfelt heat heated heater heating heave
heaven heavenly heavier heavily heavy hedge heel hegemony height heights heir held
helen helicopter hell hello helmet help helped helper helpful helping helpless
helpline helps helsinki hen hence herb herbal herd hereditary heretic heritage hero
heroic heroine herself hesitate hesitation hey hi hickory hid hidden hide hierarchy
high higher highest highlight highly highway highways hike hiker hiking hill hills
hillside hilly himself hinder hindu hint hip hippo hire historian historic historical
history hit hmm hoax hobbies hobble hobby hockey hold holder holding hole holi holiday
hollow hollywood holy home homebody homeless homelessness homemade homes homesick
hometown homework honest honestly honesty honey honeymoon honor honorable honour hood
hoof hook hoop hooray hop hope hopeful hopefully hopeless hopes hoping horizon
horizontal horn horrible horror horse horseback horsepower horses hospitable hospital
host hostage hostel hostess hostile hot hotel hotpot hour hourly hours house household
houses housewarming housewife housework housing houston hover however howl hub hug
huge hum human humanitarian humanity humans humble humbly humid humidity humiliate
humor humorous humour hunched hundred hundreds hung hunger hungry hunt hunter hunting
hurdle hurdles hurdling hurrah hurricane hurried hurry hurt hurtful husband hustle hut
hybrid hydrogen hypnotize hypocrisy hypothesis hypothetical ice iceberg iced iceland
icon iconic icy id idea ideal ideas identical identification identify identity
ideology idiom idiot idle idyllic ignoble ignorance ignorant ignore iguana ill illegal
illiterate illness illnesses illuminate illusion illustrate illustration image imagery
images imaginary imagination imaginative imagine imagined imagining imitate imitation
immaculate immediate immediately immense immerse immersive immigrant immigrate
immigration immoral immortal immune immunity impact impair impairment impatient
impending imperative imperceptible imperial impersonal implement implication imply
impolite import importance important importantly impose imposing impossible impostor
impoverish impress impressed impression impressive imprison improbable improper
improve improved improvement improving improvise impulse inaccurate inadequate
incessantly inch incidence incident inclement inclination include including inclusive
income incomplete inconvenience incorporate incorrect incorrectly increase increased
increasingly incredible incredibly incumbent incur indeed independence independent
independently index india indian indicate indication indifferent indigenous indigo
indirect indiscriminate individual individualism individuality individually indonesia
indoor indoors induce indulge industrial industrialization industry inequality
inescapable inevitable inevitably infallibility infamous infant infect infected
infection infectious infer inference inferior infinity inflation influence influenced
influential inform informal information informative informed ingenuity ingredient
inhabit inhabitant inherit initial initially initiate initiative inject injection
injure injured injury ink inland inn inner innocence innocent innovate innovation
innovative input inquire inquiry inquisition inquisitive insane insect insects insert
insidious insight insinuate insist insisted inspect inspection inspector inspiration
inspire inspired inspiring install installation instance instant instantly instead
instinct instinctively institute institution instruct instruction instructions
instructor instrument insularity insult insurance insure insurmountable intact intake
intangible integral integrate integrated integrity intellect intellectual intelligence
intelligent intend intended intense intensify intensity intensive intention intently
interact interaction interactive interest interested interesting interfere
interference interior intermediate intermittent internal international internet
interpersonal interpret interpretation interpreter interrupt interruption interval
intervene intervention interview interviewee interviewer intimate intimately
intimation intimidate intoxicate intricate intrigue intrinsic introduce introduction
invade invader invalid invaluable invariably invasion invent invented invention
inventor invest investigate investigation investment investor inveterate invisible
invitation invite inviting involve involved inward iranian ireland irish iron
ironically irregular irritate irritation island isolate isolated issue italian italy
item itinerant itself ivory ivy jack jacket jackson jade jail jake jam jamaica james
jams jan jane japan japanese jar jasmine jaw jawline jay jazz jealous jean jeans jeep
jelly jenna jenny jeremy jessica jet jewel jewelry jewish jiaozi jigsaw jill jim jimmy
job jobless jobs joe jog jogging john johnson join joined joint joke jolt jones jordan
josh journal journalism journalist journey joy joyful joyfully joyous judge judgement
judgment judy juice juicy julie jump jumped jumping junction juncture jungle junior
junk jupiter jury just justice justification justified justify juvenile kangaroo
karaoke karez kate kebab keen keep keeper keeping keeps ken kenya kept kettle kevin
key keyboard kick kid kidnap kidney kids kill killed killing kilo kilogram kilometer
kilometre kilos kimono kind kindergarten kindly kindness kinds king kingdom kiss kit
kitchen kite kitten kitty kiwi knee kneel knew knife knight knighthood knit knives
knob knock knocked knot know knowingly knowledge known knows koala koalas korea korean
kowtow krill krista kung lab label labor laboratory labour labyrinth lack ladder lady
ladybird laid lake lamb lame lamp land lander landfill landing landlord landmark lands
landscape landslide lane lanes language lantern lap laptop large largely larger
largest larry laser last lasting lastly late lately later latest latin latitude latter
laugh laughed laughing laughter launch laundry laura laureate lausanne lava lavatory
law lawn laws lawyer lay layer lazily laziness lazy lead leader leadership leading
leads leaf leaflet league leah leak leakage leaky lean leap learn learned learner
learning learnt lease leash least leather leave leaves leaving lecture lecturer led
lee left leg legacy legal legally legend legendary legibly legislation leisure lemon
lemonade lend length lengthen lengths lens lent leo leonardo leopard less lessen
lesson let lets letter letting lettuce level lever lewis lhasa liability liam liberal
liberate liberation liberty librarian library licence license licensed licked lid lie
lied life lifeless lifelike lifelong lifespan lifestyle lifetime lift lifted light
lighten lighter lighthouse lighting lightly lightning lights lightweight like liked
likelihood likely likes likewise lily limb limit limitation limited limiting limitless
limp linda line lined linen liner lines linguist linguistic linguistics lining link
lion lip lipstick liquid liquor lisa list listen listened listener listening listing
lit liter literacy literal literally literary literature litre litter littering little
live lived livelihood lively liver lives livestock living lizard load loaf loan lobby
local locally locate located location loch lock locked locker locking locks lodge
lofty log logic logical logically logo lolly london loneliness lonely long longer
longest longevity longitude longitudinal look looked looking looks loom loop loose
loosely loosen lord lorry lose loser losing loss lost lot lots lottery lotus loud
louder loudspeaker louisiana lounge love loved lovely lover loves loving low lower
lowered loyal loyalty luck luckily lucky lucy luggage lull lunar lunch lunchtime lung
lungfish lure lurk luxury lying lyric lyrics machine machinery machines mad madagascar
madam madame maddie made madly magazine magic magical magician magnet magnetic
magnificent magnifier magnitude maid mail mailbox main mainland mainly mainstream
maintain maintenance majesty major majority make makeover maker makes making malaria
malawi malay malaysia malcolm male malee mall mammal mammoth man manage management
manager mango mangrove mania manifest mankind manned manner manners manoeuvre manual
manufacture manufacturer manufacturing manuscript many maori map maple marathon marble
margie margin maria marie marine maritime mark marker market marriage married marry
mars marsh martial marvel marvelous mary mascot mashed mask mass massive master
masterpiece mat match matches matching mate material math mathematical mathematics
matt matter mattress mature maturity max maximum maya maybe mayor meadow meal mean
meander meaning meaningful meaningless means meant meantime meanwhile measurable
measure measurement meat meatball mechanic mechanical medal media mediator medical
medicine medieval meditation medium meet meeting meets melancholy melbourne melody
melon melt member membership memo memorable memorandum memorial memorisation memorise
memorization memorize memory men menace mencius mend mental mentally mention menu
menus mercenary merchant mercury mercy mere merely mermaid merrily mess message
messages messenger messy met metal metaphor meteor meter methane method metre metrics
metro mexican mexico mia mice michael michelangelo microchip microorganism microphone
microprocessor microscope middle midnight midsummer mighty migrate migration migratory
mike mild mildly mile milestone military milk milkshake milky mill miller millimeter
millimetre million millionaire millions mime mimic mince mind minded mindful minds
mindset mineral mini miniature minimum mining minister ministry minor minority minus
minute minutes miracle miraculous mirror mirth misadventure mischievous miserable
misery misfortune misjudge mislead misread miss missed missile missing mission
mississippi missouri misspelled mist mistake mistaken mistakes mister mistress misty
misunderstand misunderstanding misunderstood mix mixed mixture mm mmm mobile
mockingbird mode model models moderate moderation moderator modern modernist modest
modify module mold mole molecular molten mom moment mommy monarch monarchy monastery
monday money mongolian monitor monk monkey monopoly monotonous monster monstrous month
monthly months montreal monument mood moon mooncake mooncakes moonlight mop mopping
mora moral morality more moreover morgan moribund morning morsel mortgage moscow
mosquito mosquitoes moss most mostly motel moth mother motherland motion motivate
motivated motivating motivation motive motor motorbike motorcycle motorway motto mould
mound mount mountain mountaineering mountains mounting mourn mouse mouth mouthful
mouths movable move moved movement moves movie movies moving mozart mr mrs ms much mud
muddy muffle mug mulberry mule multicultural multiculturalism multimedia multiple
multiply mum mummy munch municipality mural murder murderer murmur muscle muscular
museum museums mushroom mushy music musical musician mustache mustard muster musty
mutt mutton mutual myriad myself mysteries mysterious mystery myth mythology nail
naive naked name namely nancy nap napkin narcissist narrator narrow nasty nation
national nationality nationwide native natural naturally nature naughty naval navel
navigate navigation navigator navy nazi nearby nearest nearly neat neatly nebula
necessarily necessary necessity neck necklace necks necktie nectar need needed needle
needs needy negate negative neglect negligence negligible negotiable neigh neighbor
neighborhood neighboring neighbour neighbourhood neighbours nephew neptune nerve
nervous nervously nest net netherlands network neutral never nevertheless new newborn
newcomer newly news newspaper next niagara nice nicely nick nickname niece nigeria
night nightingale nightlife nightmare nile nine nineteen ninety nitrogen nobel
nobleman nobody nod nodded noise noisily noisy nomadic nominate none nonetheless
nonfiction nonsense nonstop noodle noodles noon norm normal normally norman north
northeast northern northwest norway nose noses notable note notebook notebooks noted
notes nothing notice noticeable noticed notion noun nourish novel novelist novels
novice now nowadays nowhere nuclear nucleus nudge nuisance numb number numerous nurse
nurses nut nutrient nutrients nutrition nutritious nutshell oak oasis oats obesity
obey object objection objective objectively objectivity obligation oblige obscure
obscurity observation observatory observe observer obsess obsessive obsolete obstacle
obstruction obtain obvious obviously occasion occasional occasionally occupation
occupied occupy occur occurrence ocean oceania octopus odd odds offend offense
offensive offer offered offering office officer officers official officially officious
offline offshore offspring often oh ohio oil oily ointment ok okay old older oldest
olive oliver olympia olympic olympics omit once one oneself ongoing onion online only
ooh oops opaque open opened opening openly opera operate operation operational
operator opinion opponent opportunity oppose opposed opposing opposite opposition
oppress optimism optimist optimistic option optional oral orange orangutan orbit
orchard orchestra order ordered orderly ordinary organ organic organically
organisation organise organised organiser organism organization organize organized
organizer orient oriental orientation origin original originally originate ornament
ornate orphan oscar other others otherwise ottawa otter ouch ought ounce outbreak
outcome outdated outdoor outdoors outer outgoing outing outlandish outlaw outlet
outline outlook outnumber outpatient output outskirts outsource outspoken outstanding
outstretched outward oval oven overall overcame overcoat overcome overdo overestimate
overfishing overflow overhead overlook overly overnight overrun overseas overslept
overtake overthrow overtime overuse overview overweight overwhelm overwhelming owe
owing owl own owner ownership ox oxford oxygen ozone pace pacific pack package
packaging packed packet pact pad paddle page pageant pages pagoda paid pain painful
painstaking paint paintbrush painted painter painting paints pajamas pal palace pale
palm pan pancake panda pandas panel panic panicked panorama papa paper papermaking
paperwork parachute parade paradise paradox paragraph parallel paramount paraphrase
parcel pardon parent parents paris park parking parks parliament parliamentary parrot
part partial participant participation particle particular particularly partly partner
partnership parts party pass passage passenger passerby passing passion passionate
passionately passive passport password pasta paste pastoral pastry pasture pat patch
patent path patience patiently patrick patriotic patrol patronage pattern patterns
paul pauline pauper pause pave pavement pavilion paw pay paying payment pc pe pea
peabody peace peaceful peacefully peacekeeping peacemaker peach peacock peak peanut
pear pearl peasant pebble peck peculiar peculiarity pedal pedestrian peel peephole
peer pelican pen penalty pence pencil penguin penicillin peninsula pennies penny
pension pensive people pepper per perceive percent perception perceptive perfect
perfection perfectly perform performance performer perfume perhaps perilous period
periodically perish permafrost permanence permanent permanently permission permit
perpetual persecute perseverance persevere persist persistence persistent person
personal personality personally personnel perspective persuade persuasion persuasive
pertinent perturb pessimism pessimist pessimistic pest pesticide pet peter petition
petrol pets pharmacist phase phenomena phenomenon phew philanthropy philosopher
philosophical philosophy phoenix phone phones photo photocopy photograph photographer
photographic photography photos phrase physical physically physician physicist physics
physiology pi pianist piano picasso pick picked picking picnic pictograph pictorial
picture pictures pie piece pierce pierre pig pigeon piggy pigsy pile pill pillar
pillow pilot pilots pin pinch pine pineapple pink pint pioneer pipa pipe piracy pirate
pit pitch pitfall pity pizza pizzeria pla place placement places plague plain plan
plane planes planet plank planned planner planning plans plant plantation planting
plants plaster plastic plate plateau platform plato plausible play played player
players playful playground playhouse playing playtime playwright plea plead pleasant
please pleased pleasure plenty plot plough plug plum plumbing plunge plural plus pluto
pm pocket pockets pod podcast podium poem poems poet poetic poetry poets point poison
poisoning poisonous poland polar pole poles police policeman policemen policewoman
policy polish polite politely politeness political politician politics poll pollen
pollutant pollute polluted pollution polo pompeii pond ponder pony poo pool poor
poorer pop popcorn popular popularity population porcelain pork porridge port portable
portal porter portfolio portion portrait portray portuguese pose position positive
positively positronic possess possession possessions possibilities possibility
possible possibly post postage postal postcard postcode poster posthumous postman
postmen postpone postscript posture pot potato potential potentially pottery poultry
pound pounds pour poverty powder power powerful practical practice practise practised
practitioner praise prawn pray prayer precariously precaution precious precise
precisely predator predecessor predicament predict prediction predominant preface
prefer preferable preference preferential preferred pregnant prehistoric prejudice
preliminary premier premise premises premium preparation prepare prepared
preponderance preposition prescribe prescription presence present presentation
presented presenter presently preservation preserve preside president presidential
press pressure presumably presume presumptuous pretend pretentious pretoria prevent
prevention preview previous previously prey price priceless prices pride priest
primarily primary prime primeval primitive prince princess princeton principal
principle print printer printing prior priority prison prisoner pristine privacy
private privately privilege prize probability probable probably probe problem problems
procedure proceed proceeds process procession processor procrastination produce
produces product production productive productivity profession professional
professionalism professor proficiency profile profit profitable profound profoundly
program programme programmer programming progress progressive prohibit prohibition
project projector prolific prolong prolonged promenade prominent promise promised
promising promote promotion prompt promptly pronoun pronounce pronunciation proof prop
proper properly property proportion proposal propose proposition propulsion prose
prosecute prospect prosper prosperity prosperous protagonist protect protected
protecting protection protective protects protein protest protests proud proudly prove
proved proverb provide provided provides providing province provincial provocation
provoke prudent psychiatric psychological psychologist psychology pub public
publication publicity publicly publish publisher publishing pudding puff pull pulling
pulse pump pumpkin punctual punctuality punctuation punish punishable punishment pupil
puppet puppy purchase pure purely purity purple purpose purr purse pursue push pushing
put puzzle puzzled pyramid python qipao qomolangma quack quail qualification qualified
qualify qualities quality quantity quarrel quarry quarter queen queer quest question
questionnaire queue quick quickly quiet quilt quit quiz quotation quote quotient
rabbit race racial racing rack racket radar radiation radical radically radio
radioactive radish radium raft rag raid rail railway rain rainbow rainbows raincoat
raindrops rainfall rainforest raining rains rainstorm rainwater raise raised raising
rake rally rambling ramp ran random rang range ranger rank ranking rap rape rapid
rapidly rare rarely rat rate rating ratio rational rattle raw ray razor reach reached
reaches reaching react reaction read reader readily readiness reading ready reaffirm
real realise realistic reality realize realized really realm reap rear reason
reasonable reasoning reasons reassess rebel rebellion rebuild rebuilt recall recede
receipt receive received receiver recent recently reception receptionist recession
recipe recital recite reckon recluse recognise recognised recognition recognize
recognized recollect recommend reconcile reconstruct reconstruction record recorder
recording records recount recover recovery recreation recruit rectangle recur recycle
recycling red redesign reduce reducing reduction reef refer referee reference refined
refinement reflect reflection reflective reform refresh refreshed refreshing
refreshment refreshments refrigerator refugee refund refusal refuse regard regarding
regardless regards regime region regional register registration regret regular
regularly regulate regulation regulatory rehearsal rehearse reindeer reinforce
reiterate reject rejection rejoice relate related relation relationship relative
relatively relativity relax relaxation relaxed relaxing relay release relevant
reliability reliable relic relief relieve relieved religion religious relish reluctant
rely remain remaining remains remark remarkable remarkably rembrandt remedy remember
remind reminder reminisce remonstrate remote remotely removal remove renaissance
rendall renew renewable renowned rent rental rented repair repay repeal repeat
repeated repeatedly repeating repel repertoire repetition repetitive replace
replacement replicate replied reply report reporter represent representation
representative reprimand reproach reproduce reproductive reptile republic repulsive
reputable reputation request require requirement requisite rescue research researcher
researchers researching resemblance resemble resent reservation reserve reserved
reservoir residence resident residential resign resilience resist resistance resistant
resolutely resolution resolve resolved resort resource resourceful respect respectable
respected respectful respectfully respective respond response responsibility
responsible responsibly rest restaurant restaurants rested restless restoration
restore restrict restricted restriction restroom rests result results resume retain
retell retire retired retirement retrain retreat return returned returns reunion
reunite reusable reuse reveal revelation revenge revenue reverse review reviewed
revise revision revive revolution revolutionary revolve revulsion reward rewarding
rewrite rex rhetoric rhetorical rhino rhyme rhythm ribbon rice rich richer richness
rid ridden riddle ride rider rides ridge ridiculous riding rifle right righteous
rights rigid rim ring rings rio riot rip ripe ripen rise risen risk risky ritual rival
rivalry river riverbank rivers riverside road roads roadworks roam roar roast rob
robber robbery robbie robe robert robin robot robotics robots robust rock rocket rocks
rocky rod rode role roles roll roller rolling roman romance romantic rome roof rooftop
room roommate rooster root rooted roots rope rose rostrum rosy rot rotate rotten rough
roughly round roundabout route routine rover row royal rsvp rub rubber rubbish rubble
rude rug rugby rugged ruin ruined rule ruler rules rumor run rung runner running runny
runway rural rush russia russian rust rusty ryan rye sack sacred sacrifice sad sadly
sadness safari safe safeguard safely safety said sail sailing sailor saint sake salad
salary sale sales salesman saleswoman saliva sally salmon salon salt salty salute
salvage sam samantha samba same sample sand sandcastle sandra sandstorm sandwich sandy
sang sanguine santa sanya sara sarah sarcastic sardine sari sat satellite satire
satisfaction satisfactory satisfied satisfy satisfying saturday saturn sauce saucer
sausage savage save saved saving savings savoury saw say saying says scald scale scan
scanty scar scarce scarcely scare scarecrow scared scarf scary scenario scene scenery
scenic scent sceptical schedule scheme scholar scholarship school schoolbag schoolboy
schooling schoolwork schoolyard science scientific scientist scientists scissors scold
scoop score scorn scotland scottish scour scramble scrape scratch scratches scream
screen screw screwdriver script scriptwriter scroll scrooge scrub sculpt sculptor
sculpture sea seafood seahorse seal search seasick seaside seasonal seasons seat
second secondary secondhand secondly seconds secrecy secret secretary secretly secrets
section sector secure security sedately sediment sedulously see seed seedling seeds
seek seeker seem seemed seemingly seems seen sees seesaw segment seize seldom select
selection selective self selfie selfish selfless sell seller selling semester seminar
senate send senior sensation sensational sense sensible sensitive sensor sensory sent
sentence sentences separate separated separately separation sequence series serious
seriously servant serve service serving session set setback setting settle settlement
seven seventeen seventy several severe severely sew sewage sewn sex sexual shabby
shade shadow shady shaft shake shaken shakespeare shallow shame shampoo shanghai shape
share sharing shark sharp sharpen sharpener sharply shatter shave shaving shed sheep
sheer sheet shelf shell shellfish shelter shelves shepherd sherry shh shield shift
shine shined shining shiny ship shipwreck shirk shirt shiver shock shocked shocking
shoe shoebox shoes shone shook shoot shooting shoots shop shopkeeper shopper shopping
shore short shortage shortcoming shortcut shorten shortened shorter shortest shortly
shorts shot shoulder shout shouted shouting shove shovel show showcase showed shower
showers showing shown shows shrank shrewd shrimp shrink shrug shudder shun shut
shuttle shy shyness siberia sick sickle sickness side sidewalk sideways sigh sight
sighting sights sightseeing sign signal signature significance significant
significantly signify signpost signs silence silent silently silicon silk silky silly
silver similar similarity similarly simon simple simplicity simplified simplify simply
simulated simulator sin sincere sincerely sincerity sing singapore singer singing
single singular sink sinologist sip sir sister sit sitcom site situated situation six
sixteen sixty size skate skateboard skateboarding skating skeleton skeptical sketch
ski skiing skill skilled skillful skills skim skin skinny skip skipping skirt skull
sky skydiving skyscraper slack slam slander slap slaughter slave slavery sledge sleep
sleeper sleeping sleepy sleeve slept slice slide slight slightly slim slip slipper
slippery slogan slope sloth slow slumber slump small smaller smallest smart smarter
smartphone smash smell smelled smells smelly smelt smile smiled smiles smith smog
smoke smokejumper smoking smoky smooth smoothly snack snacks snail snake snap snatch
sneak sneeze sniff snob snore snow snowball snowboarding snowman snowmen snowmobile
snows soap soar sob soccer sociable social socialism socialist socialize society
sociology sock socket socks socrates soda sofa soft soften softly software soil solar
sold soldier sole solely solemn solid solidarity solitary solitude solo solution solve
solved some somebody someday somehow someone something sometime somewhat somewhere son
song songwriter soon soothe sophie sophisticated sore sorrow sorry sort sought soul
sound sounded sounding soundly soundproof sounds soundtrack soup sour source sources
south southeast southern southwest souvenir sovereignty sow soy space spacecraft
spaceflight spaces spaceship spacesuit spacewalk spacious spade spaghetti spain span
spanish spare spark sparkle sparkling sparrow spatial speak speaker speaks spear
special specialist specialize specialized specially species specific specifically
specimen spectacle spectacular spectator speculation speculative speech speechless
speed spell spelled spelling spend spent sphere spice spicy spider spiderman spiker
spill spin spinach spine spiral spirit spirits spiritual spit spite splash splendid
splendour split spoil spoke spoken spokesman sponge sponsor spoon spoonful sport
sporting sportsman sportsmanship sportsperson sportswear spot spotlight spouse sprain
sprained spray spread spring sprout spur spy squad square squeak squeeze squid
squirrel squirrels stab stability stable stack stadium staff stage stagger stain
stainless stair stairs stake stale stalk stall stamina stamp stance stand standard
standby staple star stare starfish starry start started starter starts starvation
starve starving state statement statesman station stationery statistic statistics
statue status staunch stay stayed staying steadily steady steak steal steam steamer
steaming steel steely steep steer stem step stephen stepmother steps stereo stereotype
steve stew steward stick sticker sticky stiff still stimulate stimulation sting stinky
stir stock stocking stockings stole stolen stomach stomachache stone stonehenge stones
stood stool stoop stop stopped stops storage store stored storeroom stories storm
storms stormy story storybook storyteller storytelling stout stove straight straighten
straightforward strain strand strange stranger strangers strap strategic strategy
straw strawberry stray stream street streets strength strengthen stress stressed
stressful stretch strict strictly strike striking string strip stripe striped stripes
strive stroke stroll strong stronger strongly struck structural structure structured
structures struggle stubborn stuck student students studied studies studio study
studying stuff stuffed stuffy stumble stun stunning stupid style subatomic
subconscious subdue subject subjective subjects submarine submerge submission
submissive submit subordinate subscribe subsequent subsequently subservient subsidy
substance substantial substitute subtle subtract suburb suburban subway succeed
success successful successfully such suck sudden suddenly sue suffer suffering suffice
sufficient sugar sugary suggest suggested suggestion suicide suit suitable suitcase
suite suited suits sum summarise summarize summary summer summit sun sunburned sunday
sunflower sung sunglasses sunless sunlight sunny sunrise sunset sunshine super superb
superficial superhero superior superiority superman supervise supervision supervisor
supper supplement supplies supply support supporting supportive suppose supposed
supposing supreme sure surely surf surface surfboard surfer surfing surge surgeon
surgery surgical surname surplus surprise surprised surprising surprisingly surrender
surround surroundings survey survival survive survivor susan susceptible sushi suspect
suspend suspicion suspicious sustain sustainable suzhou swallow swam swamp swan swans
swap swarm sway swayed swear sweat sweater sweaty sweden swedish sweep sweeping sweeps
sweet sweetly sweets swell swelling swept swerve swift swiftly swim swimmer swimsuit
swing swish swiss switch switzerland swollen swoop sword sydney syllable symbol
symbolic symbolically symbolise symbolism symbolize sympathetic sympathize sympathy
symphony symptom syndrome synonym synthetic syrup system systematic table tablecloth
tablet tackle tactile taekwondo tag taikonaut tail tailor take takeaway taken takes
taking tale talent talented talk talked talks tall taller tallest tame tangible
tangled tangyuan tania tank tanya tanzania tap tape target tariff task taste tasted
tasty tattoo taught tax taxi taylor tea teach teacher teachers teaching teahouse team
teammate teammates teamwork teapot tear tears tease teaspoon technical technician
technique technological technologies technology ted teddy tedious teen teenage
teenager teens teeth telegram telegraph telephone telescope television tell teller
telling tells temper temperate temperature temple tempo temporarily temporary tempt
temptation ten tenant tend tendency tender tenderness tendon tennis tense tension tent
tentative term terminal termite terrace terracotta terrestrial terrible terribly
terrific terrify terrifying territorial territory terror tested testimony testing
tether text textbook textile textiles texture thai thailand thank thankful thankfully
thanks thanksgiving theater theatre theft theme themed themselves then theoretical
theory therapy thereby therefore therein thermometer thermos thick thicker thickness
thief thieves thigh thing things think thinker thinking thinner thirst thirsty
thirteen thirtieth thirty thistle thompson thomson thorough thoroughly though thought
thoughtful thousand thousands thread threat threaten threatening three threw thrill
thrilled thriller thrilling thrive throat throb throng throw throwing thrown thrust
thumb thump thunder thunderstorm thursday thus tibetan tick ticket tickets tidal tide
tidy tie tied tiger tight tighten tightly tile tim time timed timeless timely times
timetable timid timing timmy timo tin tina tinge tiny tip tips tire tired tiredness
tiresome tiring tissue titanic title toad toast tobacco today todd toddler toe tofu
together togetherness toilet token tokyo told tolerant tolerate toll tom tomato tomb
tommy tomorrow ton tone tongs tongue tonight tony too took tool toolbox toot tooth
toothache toothbrush toothpaste top topic topics topography torch tore torn tornado
toronto torrent tortoise torture toss total totally toto touch touched touching tough
tour tourism tourist tourists tournament towards towel tower towering town toxic toy
toyota trace traces tracing track tracking tractor trade trademark trading tradition
traditional traditionally traffic tragedy tragic trail trailer train trained trainee
trainer training trait tram tramp tranquil transaction transfer transform
transformation transistor transition translate translated translation translations
translator transmission transmit transparent transplant transport transportation
transverse trap trash travel traveled traveler traveling travelled traveller
travelling tray tread treasure treat treatment treaty tree trees tremble tremendous
trench trend trial triangle triathlon tribe trick trickle tricks tricky tricycle tried
trifling trip triple triumph trivial troll trolley troop tropical trouble troubled
troublesome trousers truck true truly trumpet trunk trust trusting truth try trying
tsunami tube tuck tuesday tuition tummy tumult tune tunnel turbulence turbulent turkey
turkish turn turned turning turnover turns turpan turtle tussle tutor tv tweezers
twelve twenty twice twin twinkle twins twist twitch two type typewriter typhoon
typical typically typist tyranny tyre ugh ugly uk ultimate ultimately ultraviolet um
umbrella un unable unacceptable unavoidable unaware unbalanced unbearable uncanny
uncertain uncertainty uncharted uncle unclear uncomfortable uncomplicated
unconditional unconscious uncover undeniable underdog underestimate undergo undergone
underground undergrowth underlie underline undermine underneath understand
understandable understanding understood undertake underwater underway underwear undo
undoubtedly undue undulate unearth uneasy unemployment unesco unexceptional unexpected
unexpectedly unexplored unfair unfamiliar unfold unforeseen unforgettable unfortunate
unfortunately unfriendly unhappy unhealthy uniform unify unimportant union unique
uniquely unit unite united unity universal universally universe university unkind
unknown unless unlike unlikely unload unlock unlocking unlucky unnatural unnecessary
unpack unpaid unplanned unpleasant unplug unprecedentedly unpredictable unrealistic
unrest unsafe unsettle unsolved unstable unsure untidy untold unused unusual unwilling
upcoming update updated upgrade upheaval uplifting upload upper upright uprising upset
upside upstairs upturned upward upwards uranus urban urge urgent urgently usa usage
use used useful useless user using usual usually usurpation utah utensil utilitarian
utter vacancy vacant vacation vaccination vaccine vacuum vague vain valiant valid
valley valuable value valued van vancouver vanguard vanish vanished vapor vapour
variation varied variety various vary vase vast vat vault vegetable vegetables
vegetarian vegetation vehicle vein velvet venezuela venice venom ventilate ventilation
venture venue venus vera verb verbal verify veritable vernacular verse version versus
vertebrate vertical very vessel vest vet veteran vexed vibrate vibration vice vicinity
vicious victim victorian victory video videos vienna view viewer viewers viewpoint
vigor viking village villager villages vine vinegar violate violation violence violent
violet violin vip virtual virtually virtue virus visa visible vision visit visited
visiting visitor visits visual visualize vital vitality vitamin vivian vivid vividly
vlog vocabulary vocal vocation vocational voice voicemail void volcanic volcano
volleyball volt volume voluminous voluntary volunteer volunteers vomit vote voyage vr
vulgar vulnerability vulnerable wade wag wage wagon waist wait waited waiter waiting
waitress wake waken walk walked walker walking walks wall wallet walls wander
wandering wane want wanted wants war ward wardrobe ware warehouse warfare warm warmly
warmth warn warning warring warrior warsaw wash washed washing washington washroom
wasp waste wasteful watch watched watches watchtower water waterfall waterfront
watermelon waterproof waterworld watery wave wavelength wavy wax way ways weak weaken
weakness wealth wealthy weapon wear wearable wearing wears weary weasel weather weave
weaver web webcam website wedding wednesday weed week weekday weekend weekly weeks
weep weigh weight weiqi weird welcome welcoming welfare well wellington wendy went
west western westerner wet wetland whale whatever wheat wheel wheelbarrow wheelchair
whenever whereabouts whereas wherever whether whichever while whilst whimsical whine
whip whirlpool whisper whispered whistle white whiteboard whoa whoever whole wholly
wicked wide widely widen widespread widow width wife wig wigs wild wildlife willing
willingness willow win wind windbreaker window windows windowsill winds windy wine
wing wings winner winning wins winter wipe wire wired wireless wiring wisdom wise
wisely wish wished wit witch withdraw withdrawal withdrawn withdrew wither without
witness witty wizard woke woken wolf woman women won wonder wondered wonderful
wonderland wood woodcutter wooden woods woof wool word words wore work workaday
workaholic workbook workday worked worker workers working workout workplace works
workshop world worldwide worm wormwood worn worried worry worrying worse worship worst
worth worthwhile worthy wound wounded wounds woven wow wrap wrapper wrapping wreck
wrench wrestle wrestler wretch wretched wriggle wright wrinkle wrinkled wrist
wristband write writer writhe writing written wrong wrote wuhan yacht yakutsk yang
yard yawn yay yeah year yearly years yell yellow yes yesterday yield yoga yoghurt
yogurt young younger youngster yourself yourselves youth youthful yuan yum yummy yuri
zack zebra zero zigzag zinc zip zipper zodiac zone zongzi zoo zookeeper zoology zoom
`.trim().split(/\s+/)
