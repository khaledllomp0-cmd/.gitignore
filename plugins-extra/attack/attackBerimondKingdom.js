if (require('node:worker_threads').isMainThread)
    return module.exports = {
        pluginOptions: [
            {
                type: "Text",
                key: "commanderWhiteList",
                default: "1-99"
            },
            {
                type: "Checkbox",
                key: "lowValueChests",
                default: false
            },
            {
                type: "Checkbox",
                key: "useFeather",
                default: false
            },
            {
                type: "Checkbox",
                key: "useCoin",
                default: true
            },
            {
                type: "Checkbox",
                key: "buyTools",
                default: true
            },
            {
                type: "Checkbox",
                key: "sendTroopsOver",
                default: true
            },
            {
                type: "Checkbox",
                key: "noEventTools",
                default: false
            },
            {
                type: "Text",
                key: "wallTools",
                default: "5"
            },
            {
                type: "Text",
                key: "shieldTools",
                default: "25"
            },
        ]
    }

const pretty = require('pretty-time')
const { spendSkip } = require("../../plugins/skips.js")
const { movementEvents, ClassTypes, ClientCommands, AreaType, KingdomID, KingdomSkipType, castles, unlockInfoList, setCastle } = require('../../protocols')
const { waitToAttack, getAttackInfo, assignUnit, getTotalAmountToolsFlank, getTotalAmountToolsFront, getAmountSoldiersFlank } = require("../../plugins/attack/attack")
const { waitForCommanderAvailable, useCommander, freeCommander } = require("../../plugins/commander")
const { sendXT, waitForResult, events, botConfig } = require("../../ggeBot.js")
const err = require('../../err.json')
const units = require("../../items/units.json")
const buildings = require("../../items/buildings.json")
const { costTable, getBuildingsByGroup, upgradeBuilding } = require('../buildings.js')

const pluginOptions = botConfig.plugins[require("path").basename(__filename).slice(0, -3)] ?? {}

const troopBlackList = [277]
const kingdomID = KingdomID.berimond
const type = AreaType.watchTower
const minTroopCount = 32
const eventID = 3

let quit = false
let foundAllBeri = false
let list = []
let startBeri = 627

while (!foundAllBeri) {
    let item = buildings.find(e => e?.wodID == startBeri)
    list.push(item.wodID)
    if (!item.upgradeWodID)
        foundAllBeri = true
    if (startBeri == item.upgradeWodID)
        throw Error("Recursion")
    startBeri = item.upgradeWodID
}

async function kingdomSendTroops(sourceKingdom, targetKingdom, sendTroops) {
    await sendXT("kut", JSON.stringify({
        SCID: sourceKingdom.id,
        SKID: sourceKingdom.kingdomID,
        TKID: targetKingdom.kingdomID,
        CID: -1,
        A: sendTroops
    }))
    return waitForResult("kut", 1000 * 10)
}


const recruitTroops = castle => setCastle(castle, async () => {
    if (quit)
        return

    const { wodID } = castle.buildings.find(e => list.includes(e.wodID))

    await sendXT("spl", JSON.stringify({ LID: 3 }))
    const obj2 = (await waitForResult("spl", 1000 * 10))[0]
    let troopsRecruited = 0

    for (let i = 0; i < obj2.QS.length; i++) {
        const obj4 = obj2.QS[i]

        if (obj4.P)
            continue
        if (obj4.SI.RUT == 0)
            continue

        let troopLimit = castle.getProductionData.maxAuxilariesTroops

        troopLimit -= troopsRecruited
        troopLimit -= castle.unitInventory.reduce((lastReturn, object) =>
            units.find(obj => object.unitInfo.wodID == obj?.wodID)?.isAuxiliary ?
                lastReturn + Number(object.amount) : lastReturn, 0)

        troopLimit -= obj2.QS.reduce((lastReturn, object) =>
            object.P?.TUA ? lastReturn + object.P.TUA : lastReturn, 0)

        const stackSize = Math.min(troopLimit, Number(buildings.find(e => e?.wodID == wodID)?.stackSize))

        if (stackSize <= 0) {
            console.log("couldNotRecruitReason", "couldNotRecruitReasonTroopLimitReached")
            return setTimeout(recruitTroops, 60 * 5 * 1000, castle)
        }

        await sendXT("bup", JSON.stringify({
            LID: 3,
            WID: 14,
            AMT: stackSize,
            PO: -1,
            PWR: 0,
            SK: 73,
            SID: 10,
            AID: castle.id
        }))

        if ((await waitForResult("bup", 1000 * 10))[1] != 0) {
            console.warn("failedToRecruitTroops", `KID:${kingdomID} AID:${castle.id}`)
            return setTimeout(recruitTroops, 60 * 5 * 1000, castle)
        }
        troopsRecruited += stackSize
    }

    console.log(troopsRecruited, "recruitedTroops")

    setTimeout(recruitTroops, 60 * 5 * 1000, castle)
})
events.on("eventStop", eventInfo => {
    if (eventInfo.EID != eventID)
        return

    if (quit)
        return

    console.log("shuttingDownEvent", "eventEnded")
    quit = true
})
const skipResource = async castle => {
    while (castle.troopTransfer?.remainingTime > 0) {
        let skip = spendSkip(castle.troopTransfer.remainingTime)

        if (skip == undefined)
            throw new Error("couldntFindSkip")

        
        if(await ClientCommands.kingdomUnitTransfer(skip, kingdomID, KingdomSkipType.sendTroops) != 0)
            return
    }
}
events.on("eventStart", async eventInfo => {
    if (eventInfo.EID != eventID)
        return
    const mainCastle = castles.find(e => e.kingdomID == KingdomID.greatEmpire && e.areaInfo.type == AreaType.mainCastle)
    
    if (!unlockInfoList.find(e => e.kingdomID == kingdomID)?.isUnlocked) {
        if (mainCastle.wood < 9000 || mainCastle.stone < 9000)
            return console.warn("couldNotOpenBerimond")

        await sendXT("fsc", JSON.stringify({ ID: 2, PWR: 0, OC2: 0, SID: 10 }))
        await waitForResult("fjf", 1000 * 10)
    }
    
    const castle = castles.find(e => e.kingdomID == kingdomID && e.areaInfo.type == AreaType.beriCastle)
    const checkIfCanUpgradeBuilding = () => setCastle(castle, async () => {
        let upgrade = false
        while (true) {
            const { building, ownerID } = getBuildingsByGroup(castle, 627)[0]
            const newBuildingInfo = buildings.find(e => e.wodID == building.upgradeWodID)

            if (!newBuildingInfo)
                break

            if (!costTable(castle).every(([costObject, resourceKey, resources]) => 
                (Number(newBuildingInfo[costObject] ?? 0)) <= (resources[resourceKey] ?? 0)))
                break

            await upgradeBuilding(castle, ownerID)
            console.log("Upgraded building")
            upgrade = true
        }
        while (true) {
            const { building, ownerID } = getBuildingsByGroup(castle, 623)[0]
            const newBuildingInfo = buildings.find(e => e.wodID == building.upgradeWodID)

            if (!newBuildingInfo)
                break

            if (!costTable(castle).every(([costObject, resourceKey, resources]) =>
                (Number(newBuildingInfo[costObject] ?? 0)) <= (resources[resourceKey] ?? 0)))
                break

            await upgradeBuilding(castle, ownerID)
            console.log("Upgraded building")
            upgrade = true
        }

        if (upgrade)
            castle.emit("resourceUpdate")
    })
    castle.on("resourceUpdate", checkIfCanUpgradeBuilding)
    checkIfCanUpgradeBuilding()

    if (pluginOptions.sendTroopsOver) {
        await skipResource(castle)
    }

    quit = false

    recruitTroops(castle)

    while (!quit) {
        const commander = await waitForCommanderAvailable(pluginOptions.commanderWhiteList,
            commander => {
                return commander.getEffects().AttackSupportUnits
            },
            (a, b) => {
                let ret = b.getEffects().speedBonus - a.getEffects().speedBonus
                if(ret == 0)
                    ret = b.getEffects(type).offensiveRangeBonus - a.getEffects(type).offensiveRangeBonus
                return ret
            })
        try {
            const attackInfo = await waitToAttack(async () => {
                const { areaInfo } = await ClientCommands.getNextMapObject(type, kingdomID) //check if burning
                const level = areaInfo.extraData[4]

                const commanderStats = commander.getEffects(type)
                const attackInfo = getAttackInfo(kingdomID, castle, areaInfo, commander, level, undefined, pluginOptions, commanderStats.additionalWaves)

                const attackerMeleeTroops = []
                const attackerRangeTroops = []
                const attackerBerimondTools = []
                const attackerWallBerimondTools = []
                const attackerGateBerimondTools = []
                const attackerShieldBerimondTools = []
                const attackerBannerKhanTools = []

                const attackerWallTools = []
                const attackerShieldTools = []

                for (let i = 0; i < castle.unitInventory.length; i++) {
                    const unit = castle.unitInventory[i]
                    if (unit.amount <= 0)
                        continue

                    if (unit.unitInfo.wodID == 277)
                        continue

                    else if (unit.unitInfo.pointBonus != undefined && !pluginOptions.noEventTools) {
                        if (unit.unitInfo.gateBonus)
                            attackerGateBerimondTools.push(unit)
                        else if (unit.unitInfo.wallBonus)
                            attackerWallBerimondTools.push(unit)
                        else if (unit.unitInfo.defRangeBonus)
                            attackerShieldBerimondTools.push(unit)
                        else
                            attackerBerimondTools.push(unit)
                    }
                    else if (unit.unitInfo.pointBonus == undefined &&
                        unit.unitInfo.toolCategory &&
                        unit.unitInfo.usageEventID == undefined &&
                        unit.unitInfo.allowedToAttack == undefined &&
                        unit.unitInfo.typ == 'Attack' &&
                        unit.unitInfo.amountPerWave == undefined
                    ) {
                        if (unit.unitInfo.wallBonus)
                            attackerWallTools.push(unit)
                        else if (unit.unitInfo.defRangeBonus)
                            attackerShieldTools.push(unit)
                    }
                    else if (unit.unitInfo.fightType == 0) {
                        if (unit.unitInfo.role == "melee")
                            attackerMeleeTroops.push(unit)
                        else if (unit.unitInfo.role == "ranged")
                            attackerRangeTroops.push(unit)
                    }
                }

                let allTroopCount = 0

                attackerRangeTroops.forEach(e => allTroopCount += e.amount)
                attackerMeleeTroops.forEach(e => allTroopCount += e.amount)

                if (allTroopCount < minTroopCount) {
                    if (!pluginOptions.sendTroopsOver)
                        throw "NO_MORE_TROOPS"

                    await sendXT("fuc", JSON.stringify({ CID: castle.id }))
                    let troopSendLimit = Number((await waitForResult("fuc", 1000 * 10))[0].FUC)
                    let troopSendLimitRemaining = troopSendLimit
                    if (troopSendLimitRemaining > 80) {
                        let attackerMeleeTroops = []
                        let attackerRangeTroops = []
                        for (let i = 0; i < mainCastle.unitInventory.length; i++) {
                            const unit = mainCastle.unitInventory[i]

                            if(unit.amount <= 0)
                                continue

                            if (troopBlackList.includes(unit.unitInfo.wodID))
                                continue

                            if (unit.unitInfo.fightType == 0 &&
                                unit.unitInfo.meadSupply == undefined &&
                                unit.unitInfo.beefSupply == undefined &&
                                unit.amount >= 32) {
                                if (unit.unitInfo.role == "melee")
                                    attackerMeleeTroops.push(unit)
                                else if (unit.unitInfo.role == "ranged")
                                    attackerRangeTroops.push(unit)
                            }
                        }
                        let sendTroops = []
                        for (let i = 0; i < 10; i++) {
                            const unitSlot = [-1, 0]
                            troopSendLimitRemaining -= assignUnit(unitSlot,
                                attackerRangeTroops.length > 0 ? attackerRangeTroops : attackerMeleeTroops,
                                troopSendLimitRemaining)

                            sendTroops.push(unitSlot)

                            if (troopSendLimitRemaining == 0)
                                break
                        }
                        if (!sendTroops.every(e => e[0] == -1)) {
                            let [,r] = await kingdomSendTroops(mainCastle, castle, sendTroops)
                            if(r)
                                 debugger
                            await skipResource(castle)

                            console.log(troopSendLimit - troopSendLimitRemaining, "troopsMovedOver")
                            return
                        }
                        await sendXT("dcl", JSON.stringify({ CD: 1 }))
                        await waitForResult("dcl", 1000 * 10)
                    }
                    throw "NO_MORE_TROOPS"
                }

                attackerBerimondTools.sort((a, b) =>
                    Number(b.unitInfo.pointBonus) - Number(a.unitInfo.pointBonus))
                attackerGateBerimondTools.sort((a, b) =>
                    Number(b.unitInfo.pointBonus) - Number(a.unitInfo.pointBonus))
                attackerWallBerimondTools.sort((a, b) =>
                    Number(b.unitInfo.pointBonus) - Number(a.unitInfo.pointBonus))
                attackerShieldBerimondTools.sort((a, b) =>
                    Number(b.unitInfo.pointBonus) - Number(a.unitInfo.pointBonus))

                if (pluginOptions.lowValueChests) {
                    attackerBannerKhanTools.reverse()
                    attackerBerimondTools.reverse()
                    attackerGateBerimondTools.reverse()
                    attackerWallBerimondTools.reverse()
                    attackerShieldBerimondTools.reverse()
                }

                attackerWallTools.sort((a, b) =>
                    Number(a.unitInfo.wallBonus) - Number(b.unitInfo.wallBonus))

                attackerShieldTools.sort((a, b) =>
                    Number(a.unitInfo.defRangeBonus) - Number(b.unitInfo.defRangeBonus))

                attackerWallBerimondTools.push(...attackerWallTools)
                attackerShieldBerimondTools.push(...attackerShieldTools)
                if (pluginOptions.buyTools && (attackerWallBerimondTools.length == 0 ||
                    attackerShieldBerimondTools.length == 0)) {
                    await setCastle(castle, async () => {
                        if (attackerWallBerimondTools.length == 0) {
                            await sendXT("sbp", JSON.stringify({ PID: 28, BT: 0, TID: 27, AMT: 300, KID: 10, AID: -1, PC2: -1, BA: 0, PWR: 0, _PO: -1 }))
                            const [, r] = await waitForResult("sbp", 1000 * 10, (obj, r) => {
                                if (r != 0)
                                    return true
                                if (obj.PID == 28 &&
                                    obj.AMT == 300)
                                    return true
                            })

                            if (r != 0)
                                throw "couldntGatherTools"
                            console.log(300, "laddersBrought")
                        }
                        if (attackerShieldBerimondTools.length == 0) {
                            await sendXT("sbp", JSON.stringify({ PID: 36, BT: 0, TID: 27, AMT: 300, KID: 10, AID: -1, PC2: -1, BA: 0, PWR: 0, _PO: -1 }))
                            const [, r] = await waitForResult("sbp", 1000 * 10, (obj, r) => {
                                if (r != 0)
                                    return true
                                if (obj.PID == 36 &&
                                    obj.AMT == 300)
                                    return true
                            })

                            if (r != 0)
                                throw "couldntGatherTools"
                            console.log(300, "shieldsBrought")
                        }
                    })
                    await sendXT("dcl", JSON.stringify({ CD: 1 }))
                    await waitForResult("dcl", 1000 * 10)
                }
                if (attackerWallBerimondTools.length == 0 || attackerShieldBerimondTools.length == 0) {
                    if (!pluginOptions.buyTools)
                        throw "NO_MORE_TOOLS"
                    return
                }

                const checkIfNeeded = (unitSlot, tool, toolCount) => {
                    if (!tool[0]?.unitInfo?.pointBonus) {
                        return 0
                    }
                    return assignUnit(unitSlot, tool, toolCount)
                }
                const checkIfNeededLeftFlank = (unitSlot, tool, i, toolCount) => {
                    if (!tool[0]?.unitInfo?.pointBonus) {

                        toolCount = Math.min(toolCount, i == 0 ? Number(pluginOptions.wallTools) : Number(pluginOptions.shieldTools))
                    }
                    else {
                        toolCount = Math.min(toolCount, i == 0 ? 10 : 20)
                    }
                    return assignUnit(unitSlot, tool, toolCount)
                }
                attackInfo.A.forEach((wave, index) => {
                    const maxToolsFlank = getTotalAmountToolsFlank(level, 0)
                    const maxToolsFront = getTotalAmountToolsFront(level)

                    const desiredToolCount = attackerBerimondTools.length == 0 ? 20 : 10
                    
                    const maxTroopFlank = attackerRangeTroops.length > 0 && commanderStats.offensiveRangeBonus >= 100 ? 32 : getAmountSoldiersFlank(level)

                    let maxTools = maxToolsFlank
                    if (index == 0) {
                        wave.L.T.forEach((unitSlot, i) =>
                            maxTools -= checkIfNeededLeftFlank(unitSlot, i == 0 ?
                                attackerWallBerimondTools : attackerShieldBerimondTools, i, maxTools))

                        maxTools = maxToolsFlank
                        wave.R.T.forEach((unitSlot, i) =>
                            maxTools -= checkIfNeeded(unitSlot, i == 0 ?
                                attackerWallBerimondTools : attackerShieldBerimondTools, Math.min(maxTools, desiredToolCount)))

                        maxTools = maxToolsFront
                        wave.M.T.forEach((unitSlot, i) =>
                            maxTools -= checkIfNeeded(unitSlot, i == 0 ? attackerWallBerimondTools :
                                i == 1 ? attackerGateBerimondTools : attackerShieldBerimondTools, Math.min(maxTools, desiredToolCount)))

                        let maxTroops = maxTroopFlank

                        wave.L.U.forEach((unitSlot, i) =>
                            maxTroops -= assignUnit(unitSlot, attackerRangeTroops.length <= 0 ?
                                attackerMeleeTroops : attackerRangeTroops, maxTroops))
                        maxTroops = maxTroopFlank
                    }
                    else {
                        const selectTool = i => {
                            let tools = attackerBerimondTools
                            if (tools.length == 0) {
                                if (i == 0) {
                                    tools = attackerWallBerimondTools
                                    if (tools.length == 0)
                                        tools = attackerShieldBerimondTools
                                }
                                else if (i == 1) {
                                    tools = attackerShieldBerimondTools
                                    if (tools.length == 0)
                                        tools = attackerWallBerimondTools
                                }
                                if (i == 2) {
                                    tools = attackerGateBerimondTools
                                    if (tools.length == 0)
                                        tools = attackerWallBerimondTools
                                    if (tools.length == 0)
                                        tools = attackerShieldBerimondTools
                                }
                            }
                            return tools
                        }

                        wave.L.T.forEach((unitSlot, i) =>
                            maxTools -= checkIfNeeded(unitSlot, selectTool(0), maxTools))
                        maxTools = maxToolsFlank
                        wave.R.T.forEach((unitSlot, i) =>
                            maxTools -= checkIfNeeded(unitSlot, selectTool(1), maxTools))
                        maxTools = maxToolsFront
                        wave.M.T.forEach((unitSlot, i) =>
                            maxTools -= checkIfNeeded(unitSlot, selectTool(2), maxTools))

                        if (!(wave.L.T[0][0] == -1 && wave.M.T[0][0] == -1 && wave.R.T[0][0] == -1)) {
                            wave.L.U.forEach((unitSlot, i) =>
                                assignUnit(unitSlot, attackerRangeTroops.length <= 0 ?
                                    attackerMeleeTroops : attackerRangeTroops, 1))
                        }
                    }
                })

                await sendXT("cra", JSON.stringify(attackInfo))

                let [obj, result] = await waitForResult("cra", 1000 * 10, (obj, result) => {
                    if (result != 0)
                        return true

                    if (obj.AAM.M.KID != kingdomID || obj.AAM.M.TA[0] != type)
                        return false
                    return true
                })

                if (result != 0)
                    throw err[result]

                return obj
            })
            if (!attackInfo) {
                freeCommander(commander.lordID)
                continue
            }

            console.info("hittingTargetAttack", 'C', attackInfo.AAM.UM.L.VIS + 1, ' ', attackInfo.AAM.M.TA[1], ':', attackInfo.AAM.M.TA[2], " ", pretty(Math.round(1000000000 * Math.abs(Math.max(0, attackInfo.AAM.M.TT - attackInfo.AAM.M.PT))), 's'), "tillImpactAttack")
        } catch (e) {
            freeCommander(commander.lordID)
            switch (e) {
                case "NO_MORE_TROOPS":
                    function waitForReturn(/** @type {import("../../protocols.js").ClassTypes.Movement} */ movement, resolve) {
                            if (movement.kingdomID != kingdomID)
                                return

                            resolve()
                    }
                    console.log("Waiting for troops")
                    let timer
                    await Promise.race([
                        new Promise(resolve => movementEvents.on("return", movement =>  waitForReturn(movement, resolve))),
                        new Promise(resolve => timer = setTimeout(resolve, 1000 * 30).unref())
                    ])
                    
                    movementEvents.off("return", waitForReturn)
                    clearTimeout(timer)
                    await sendXT("dcl", JSON.stringify({ CD: 1 }))
                    await waitForResult("dcl", 1000 * 10)
                    break
                case "LORD_IS_USED":
                    useCommander(commander.lordID)
                case "COOLING_DOWN":
                case "TIMED_OUT":
                case "MISSING_UNITS":
                case "CANT_START_NEW_ARMIES":
                    break
                default:
                    console.error(e)
                    quit = true
            }
        }
    }
})
