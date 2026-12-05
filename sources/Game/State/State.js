import Time from './Time.js'
import Controls from './Controls.js'
import Viewport from './Viewport.js'
import DayCycle from './DayCycle.js'
import Sun from './Sun.js'
import Weather from './Weather.js'
import Camp from './Camp.js'
import Player from './Player.js'
import Terrains from './Terrains.js'
import Chunks from './Chunks.js'
import Wildlife from './Wildlife.js'
import Wanderers from './Wanderers.js'
import Collectibles from './Collectibles.js'
import Favours from './Favours.js'
import Upgrades from './Upgrades.js'
import Festival from './Festival.js'
import Lookouts from './Lookouts.js'
import Cave from './Cave.js'
import Knacks from './Knacks.js'
import Scenery from './Scenery.js'
import CampChat from './CampChat.js'
import CampJobs from './CampJobs.js'
import Voices from './Voices.js'
import Corners from './Corners.js'
import Builds from './Builds.js'
import Trails from './Trails.js'
import CampVisits from './CampVisits.js'
import Bigfoot from './Bigfoot.js'
import Ducks from './Ducks.js'
import Blobs from './Blobs.js'
import WorldMap from './WorldMap.js'
import Sightings from './Sightings.js'
import KarateCow from './KarateCow.js'
import Dojo from './Dojo.js'
import Hideout from './Hideout.js'
import Kage from './Kage.js'
import FoxFriend from './FoxFriend.js'

export default class State
{
    static instance

    static getInstance()
    {
        return State.instance
    }

    constructor()
    {
        if(State.instance)
            return State.instance

        State.instance = this

        this.time = new Time()
        this.controls = new Controls()
        this.viewport = new Viewport()
        this.day = new DayCycle()
        this.sun = new Sun()
        this.weather = new Weather()
        this.camp = new Camp()
        this.lookouts = new Lookouts()
        this.cave = new Cave()
        this.voices = new Voices()
        this.player = new Player()
        this.terrains = new Terrains()
        this.chunks = new Chunks()
        this.wildlife = new Wildlife()
        this.wanderers = new Wanderers()
        this.collectibles = new Collectibles()
        this.favours = new Favours()
        this.upgrades = new Upgrades()
        this.knacks = new Knacks()
        this.trails = new Trails()
        this.dojo = new Dojo()
        this.hideout = new Hideout()
        this.kage = new Kage()
        this.scenery = new Scenery()
        this.campChat = new CampChat()
        this.campJobs = new CampJobs()
        this.corners = new Corners()
        this.builds = new Builds()
        this.campVisits = new CampVisits()
        this.bigfoot = new Bigfoot()
        this.ducks = new Ducks()
        this.blobs = new Blobs()
        this.map = new WorldMap()
        this.sightings = new Sightings()
        this.karateCow = new KarateCow()
        this.dojo.listen()
        this.foxFriend = new FoxFriend()
        this.festival = new Festival()
    }

    resize()
    {
        this.viewport.resize()
    }

    update()
    {
        this.time.update()
        this.controls.update()
        this.day.update()
        this.sun.update()
        this.weather.update()
        this.player.update()
        this.camp.update()
        this.chunks.update()
        this.wildlife.update()
        this.wanderers.update()
        this.collectibles.update()
        this.lookouts.update()
        this.cave.update()
        this.voices.update()
        this.campChat.update()
        this.campJobs.update()
        this.corners.update()
        this.builds.update()
        this.campVisits.update()
        this.bigfoot.update()
        this.ducks.update()
        this.blobs.update()
        this.map.update()
        this.sightings.update()
        this.karateCow.update()
        this.dojo.update()
        this.hideout.update()
        this.kage.update()
        this.foxFriend.update()
        this.favours.update()
        this.festival.update()
    }
}